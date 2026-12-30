-- 1-4 ledger: all entry writes through RPCs, per-user seq counter, seq hidden from clients,
-- cancel / partial cancel / trash as independent states, per-item 최후의 변론, group bot image.
-- One transaction: the CLI adds none, and the seq backfill needs the table lock.
begin;

------------------------------------------------------------
-- entries: new state columns
------------------------------------------------------------
alter table public.entries rename column status to review_status;
alter table public.entries
  add column canceled_at timestamptz,
  add column trashed_at timestamptz,
  add column edited_at timestamptz,
  add column plea text check (plea is null or char_length(plea) between 1 and 160),
  add column counted_amount integer not null default 0;

-- Existing rows: contribution = amount.
update public.entries set counted_amount = amount;

create table public.entry_cancellations (
  id bigint generated always as identity primary key,
  entry_id bigint not null references public.entries (id) on delete cascade,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now(),
  reverted_at timestamptz
);
create index entry_cancellations_entry_idx on public.entry_cancellations (entry_id);

create table public.entry_edits (
  id bigint generated always as identity primary key,
  entry_id bigint not null references public.entries (id) on delete cascade,
  edited_at timestamptz not null default now(),
  old_name text not null,
  old_amount integer not null,
  old_date date not null,
  old_is_fixed boolean not null
);
create index entry_edits_entry_idx on public.entry_edits (entry_id);

------------------------------------------------------------
-- seq: persistent per-user counter (no reuse after delete)
------------------------------------------------------------
create table public.entry_counters (
  user_id uuid primary key references auth.users (id) on delete cascade,
  next_seq integer not null
);

lock table public.entries in share row exclusive mode;
insert into public.entry_counters (user_id, next_seq)
select u.id, coalesce(max(e.seq), 0) + 1
from auth.users u
left join public.entries e on e.user_id = u.id
group by u.id;

create or replace function public.entries_assign_seq() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.entry_counters as c (user_id, next_seq)
    values (new.user_id, 2)
    on conflict (user_id) do update set next_seq = c.next_seq + 1
    returning c.next_seq - 1 into new.seq;
  else
    new.seq := old.seq;
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

------------------------------------------------------------
-- Contribution to totals / ranking / 빵원
------------------------------------------------------------
create function public.recalc_entry(eid bigint) returns void
language sql security definer set search_path = '' as $$
  update public.entries e
  set counted_amount = case
    when e.canceled_at is not null or e.trashed_at is not null then 0
    else e.amount - coalesce((
      select sum(c.amount) from public.entry_cancellations c
      where c.entry_id = e.id and c.reverted_at is null
    ), 0)
  end
  where e.id = eid;
$$;

-- Locks one of my entries for a state change; raises if not mine.
create function public.lock_my_entry(eid bigint) returns public.entries
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries;
begin
  select * into e from public.entries where id = eid and user_id = (select auth.uid()) for update;
  if not found then
    raise exception 'entry not found';
  end if;
  return e;
end;
$$;

------------------------------------------------------------
-- Entry RPCs (the only write path for clients)
------------------------------------------------------------
create function public.add_entry(
  p_date date, p_name text, p_amount integer, p_is_fixed boolean default false, p_plea text default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  eid bigint;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  if p_amount = 0 then raise exception 'amount must not be 0'; end if;
  insert into public.entries (user_id, date, name, amount, is_fixed, plea, counted_amount)
  values ((select auth.uid()), p_date, trim(p_name), p_amount, coalesce(p_is_fixed, false), nullif(trim(p_plea), ''), p_amount)
  returning id into eid;
  return eid;
end;
$$;

create function public.edit_entry(
  p_id bigint, p_date date, p_name text, p_amount integer, p_is_fixed boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
  canceled_sum integer;
begin
  select coalesce(sum(amount), 0) into canceled_sum
  from public.entry_cancellations where entry_id = p_id and reverted_at is null;
  if p_amount = 0 or (canceled_sum > 0 and p_amount < canceled_sum) then
    raise exception 'amount below partial cancellations';
  end if;
  if e.name is distinct from trim(p_name) or e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then
    insert into public.entry_edits (entry_id, old_name, old_amount, old_date, old_is_fixed)
    values (e.id, e.name, e.amount, e.date, e.is_fixed);
    update public.entries
    set name = trim(p_name), amount = p_amount, date = p_date, is_fixed = p_is_fixed, edited_at = now()
    where id = p_id;
    perform public.recalc_entry(p_id);
  end if;
end;
$$;

create function public.set_plea(p_id bigint, p_plea text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_entry(p_id);
  update public.entries set plea = nullif(trim(p_plea), '') where id = p_id;
end;
$$;

create function public.set_entry_canceled(p_id bigint, p_canceled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_entry(p_id);
  update public.entries set canceled_at = case when p_canceled then now() end where id = p_id;
  perform public.recalc_entry(p_id);
end;
$$;

create function public.partial_cancel(p_id bigint, p_amount integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
  canceled_sum integer;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  select coalesce(sum(amount), 0) into canceled_sum
  from public.entry_cancellations where entry_id = p_id and reverted_at is null;
  if canceled_sum + p_amount > e.amount then
    raise exception 'partial cancellations exceed the original amount';
  end if;
  insert into public.entry_cancellations (entry_id, amount) values (p_id, p_amount);
  perform public.recalc_entry(p_id);
end;
$$;

create function public.revert_partial_cancel(p_cancel_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eid bigint;
begin
  select entry_id into eid from public.entry_cancellations where id = p_cancel_id;
  perform public.lock_my_entry(eid);
  update public.entry_cancellations set reverted_at = now() where id = p_cancel_id and reverted_at is null;
  perform public.recalc_entry(eid);
end;
$$;

create function public.set_entry_trashed(p_id bigint, p_trashed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_entry(p_id);
  update public.entries set trashed_at = case when p_trashed then now() end where id = p_id;
  perform public.recalc_entry(p_id);
end;
$$;

------------------------------------------------------------
-- Groups: auto group for a solo user, monthly totals, bot image
------------------------------------------------------------
alter table public.groups add column bot_image_url text;

create function public.ensure_my_group() returns public.groups
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  select gr.* into g
  from public.groups gr
  join public.group_members m on m.group_id = gr.id
  where m.user_id = (select auth.uid())
  order by m.joined_at
  limit 1;
  if not found then
    g := public.create_group('붐따들의 모임');
  end if;
  return g;
end;
$$;

-- Variable (non-fixed) counted spend per member for a date range. Members only.
create function public.group_month_totals(gid uuid, from_date date, to_date date)
returns table (user_id uuid, nickname text, avatar_url text, total bigint)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.nickname, p.avatar_url,
    coalesce(sum(e.counted_amount) filter (where not e.is_fixed), 0) as total
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  left join public.entries e
    on e.user_id = m.user_id and e.date between from_date and to_date
  where m.group_id = gid and public.is_group_member(gid)
  group by m.user_id, p.nickname, p.avatar_url;
$$;

-- Only the group creator changes the shared bot image (existing group rule: creator owns settings).
create function public.set_group_bot_image(gid uuid, url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.groups set bot_image_url = nullif(url, '')
  where id = gid and created_by = (select auth.uid());
  if not found then
    raise exception 'only the group creator can change the bot image';
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bot-images', 'bot-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create policy "bot-images: creator uploads to own group folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'bot-images'
    and exists (
      select 1 from public.groups g
      where g.id::text = (storage.foldername(name))[1] and g.created_by = (select auth.uid())
    )
  );
create policy "bot-images: creator deletes own group folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'bot-images'
    and exists (
      select 1 from public.groups g
      where g.id::text = (storage.foldername(name))[1] and g.created_by = (select auth.uid())
    )
  );

------------------------------------------------------------
-- Privileges
------------------------------------------------------------
-- Writes only through the RPCs above.
revoke insert, update, delete on public.entries from authenticated;
drop policy "entries: insert me" on public.entries;
drop policy "entries: update me" on public.entries;
drop policy "entries: delete me" on public.entries;

-- Reads: every column except seq. Row filtering stays with the existing RLS (me + group mates).
revoke select on public.entries from authenticated;
grant select (
  id, user_id, date, name, amount, is_fixed, card, raw_merchant, source, review_status,
  created_at, canceled_at, trashed_at, edited_at, plea, counted_amount
) on public.entries to authenticated;

alter table public.entry_cancellations enable row level security;
alter table public.entry_edits enable row level security;
alter table public.entry_counters enable row level security;
revoke all on public.entry_cancellations, public.entry_edits, public.entry_counters from anon, authenticated;
grant select on public.entry_cancellations, public.entry_edits to authenticated;

create policy "entry_cancellations: read me + mates" on public.entry_cancellations
  for select to authenticated
  using (exists (select 1 from public.entries e where e.id = entry_id and public.shares_group_with(e.user_id)));
create policy "entry_edits: read me + mates" on public.entry_edits
  for select to authenticated
  using (exists (select 1 from public.entries e where e.id = entry_id and public.shares_group_with(e.user_id)));

revoke execute on function
  public.recalc_entry(bigint), public.lock_my_entry(bigint),
  public.add_entry(date, text, integer, boolean, text), public.edit_entry(bigint, date, text, integer, boolean),
  public.set_plea(bigint, text), public.set_entry_canceled(bigint, boolean), public.partial_cancel(bigint, integer),
  public.revert_partial_cancel(bigint), public.set_entry_trashed(bigint, boolean),
  public.ensure_my_group(), public.group_month_totals(uuid, date, date), public.set_group_bot_image(uuid, text)
from public, anon;
grant execute on function
  public.add_entry(date, text, integer, boolean, text), public.edit_entry(bigint, date, text, integer, boolean),
  public.set_plea(bigint, text), public.set_entry_canceled(bigint, boolean), public.partial_cancel(bigint, integer),
  public.revert_partial_cancel(bigint), public.set_entry_trashed(bigint, boolean),
  public.ensure_my_group(), public.group_month_totals(uuid, date, date), public.set_group_bot_image(uuid, text)
to authenticated;

commit;
