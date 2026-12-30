-- Boomdda initial schema: tables, RLS, triggers, avatars storage.
-- Rule of thumb: read = me + group mates, write = me only. Secrets (webhook token) = me only.

------------------------------------------------------------
-- Types
------------------------------------------------------------
create type public.entry_source as enum ('manual', 'screenshot', 'push');
create type public.entry_status as enum ('pending', 'confirmed');

------------------------------------------------------------
-- Tables
------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20),
  avatar_url text,
  created_at timestamptz not null default now()
);

-- Kept apart from profiles so group mates can read nicknames but never tokens.
create table public.webhook_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.entries (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  seq integer not null,                       -- per-user record number; server-side only, never shown in UI
  date date not null,                         -- KST calendar day
  name text not null check (char_length(name) between 1 and 50),
  amount integer not null,                    -- KRW; negative = refund / settlement received
  is_fixed boolean not null default false,
  card text,
  raw_merchant text,
  source public.entry_source not null default 'manual',
  status public.entry_status not null default 'confirmed',
  created_at timestamptz not null default now(),
  unique (user_id, seq)
);
create index entries_user_date_idx on public.entries (user_id, date);

create table public.day_closes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, date)
);

create table public.fixed_costs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 50),
  primary key (user_id, name)
);

create table public.merchant_aliases (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  raw_merchant text not null,
  name text not null check (char_length(name) between 1 and 50),
  primary key (user_id, raw_merchant)
);

------------------------------------------------------------
-- Helpers (security definer so RLS policies don't recurse)
------------------------------------------------------------
create function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = (select auth.uid())
  );
$$;

create function public.shares_group_with(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select other = (select auth.uid()) or exists (
    select 1
    from public.group_members a
    join public.group_members b on a.group_id = b.group_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;

------------------------------------------------------------
-- Triggers
------------------------------------------------------------
-- New auth user -> profile (Kakao nickname/photo when present) + webhook token.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, nickname, avatar_url)
  values (
    new.id,
    left(coalesce(
      nullif(trim(meta ->> 'nickname'), ''),
      nullif(trim(meta ->> 'name'), ''),
      nullif(trim(meta ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      '사용자'
    ), 20),
    coalesce(meta ->> 'avatar_url', meta ->> 'picture')
  );
  insert into public.webhook_tokens (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- seq is assigned by the server and can't be changed by clients.
create function public.entries_assign_seq() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext(new.user_id::text));
    select coalesce(max(seq), 0) + 1 into new.seq
    from public.entries where user_id = new.user_id;
  else
    new.seq := old.seq;
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

create trigger entries_seq
  before insert or update on public.entries
  for each row execute function public.entries_assign_seq();

------------------------------------------------------------
-- RPCs: group create/join, token rotation
------------------------------------------------------------
create function public.create_group(group_name text) returns public.groups
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated';
  end if;
  insert into public.groups (name, created_by) values (group_name, (select auth.uid())) returning * into g;
  insert into public.group_members (group_id, user_id) values (g.id, (select auth.uid()));
  return g;
end;
$$;

create function public.join_group(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated';
  end if;
  select id into gid from public.groups where invite_code = code;
  if gid is null then
    raise exception 'invalid invite code';
  end if;
  insert into public.group_members (group_id, user_id)
  values (gid, (select auth.uid()))
  on conflict do nothing;
  return gid;
end;
$$;

create function public.regenerate_webhook_token() returns uuid
language sql security definer set search_path = '' as $$
  update public.webhook_tokens
  set token = gen_random_uuid()
  where user_id = (select auth.uid())
  returning token;
$$;

revoke execute on function
  public.is_group_member(uuid), public.shares_group_with(uuid), public.handle_new_user(),
  public.entries_assign_seq(), public.create_group(text), public.join_group(text),
  public.regenerate_webhook_token()
from public, anon;
grant execute on function
  public.is_group_member(uuid), public.shares_group_with(uuid),
  public.create_group(text), public.join_group(text), public.regenerate_webhook_token()
to authenticated;

------------------------------------------------------------
-- Grants (explicit; RLS below decides which rows)
------------------------------------------------------------
revoke all on public.profiles, public.webhook_tokens, public.groups, public.group_members,
  public.entries, public.day_closes, public.fixed_costs, public.merchant_aliases from anon;

grant select, update on public.profiles to authenticated;
grant select on public.webhook_tokens to authenticated;
grant select on public.groups, public.group_members to authenticated;
grant delete on public.group_members to authenticated;
grant select, insert, update, delete on public.entries to authenticated;
grant select, insert, delete on public.day_closes, public.fixed_costs to authenticated;
grant select, insert, update, delete on public.merchant_aliases to authenticated;

------------------------------------------------------------
-- RLS
------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.webhook_tokens enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.entries enable row level security;
alter table public.day_closes enable row level security;
alter table public.fixed_costs enable row level security;
alter table public.merchant_aliases enable row level security;

create policy "profiles: read me + mates" on public.profiles
  for select to authenticated using (public.shares_group_with(id));
create policy "profiles: update me" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "webhook_tokens: read me" on public.webhook_tokens
  for select to authenticated using (user_id = (select auth.uid()));

create policy "groups: read if member" on public.groups
  for select to authenticated using (public.is_group_member(id));

create policy "group_members: read if member" on public.group_members
  for select to authenticated using (public.is_group_member(group_id));
create policy "group_members: leave" on public.group_members
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "entries: read me + mates" on public.entries
  for select to authenticated using (public.shares_group_with(user_id));
create policy "entries: insert me" on public.entries
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "entries: update me" on public.entries
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "entries: delete me" on public.entries
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "day_closes: read me + mates" on public.day_closes
  for select to authenticated using (public.shares_group_with(user_id));
create policy "day_closes: insert me" on public.day_closes
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "day_closes: delete me" on public.day_closes
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "fixed_costs: read me + mates" on public.fixed_costs
  for select to authenticated using (public.shares_group_with(user_id));
create policy "fixed_costs: insert me" on public.fixed_costs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "fixed_costs: delete me" on public.fixed_costs
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "merchant_aliases: all me" on public.merchant_aliases
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

------------------------------------------------------------
-- Storage: avatars (public read by URL, write only to own folder)
------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create policy "avatars: upload own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: update own folder" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: delete own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
