alter table public.webhook_tokens add column auto_confirm boolean not null default false;

create table public.push_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  app_package text not null,
  posted_at timestamptz,
  raw_text text not null,
  text_hash text not null,
  amount integer not null,
  suspected_duplicate boolean not null default false,
  received_at timestamptz not null default now(),
  entry_id bigint references public.entries(id) on delete set null
);
create unique index push_events_exact on public.push_events(user_id, app_package, posted_at, text_hash)
  where posted_at is not null;
create index push_events_recent on public.push_events(user_id, amount, received_at);
alter table public.push_events enable row level security;
revoke all on public.push_events from public, anon, authenticated;
grant select on public.push_events to authenticated;
create policy "owner reads own alert details" on public.push_events for select to authenticated
  using (user_id = (select auth.uid()));

create function public.set_push_auto_confirm(enabled boolean) returns void
language sql security definer set search_path = '' as $$
  update public.webhook_tokens set auto_confirm = coalesce(enabled, false) where user_id = (select auth.uid());
$$;

create function public.receive_card_push(
  p_token uuid, p_package text, p_posted_at timestamptz, p_text text, p_hash text,
  p_date date, p_merchant text, p_amount integer
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  auto_confirm boolean;
  suspect boolean;
  item_name text;
  new_entry bigint;
begin
  select w.user_id, w.auto_confirm into owner_id, auto_confirm
  from public.webhook_tokens w where w.token = p_token for update;
  if not found then return 'unauthorized'; end if;
  if p_posted_at is not null and exists (
    select 1 from public.push_events e where e.user_id = owner_id and e.app_package = p_package
    and e.posted_at = p_posted_at and e.text_hash = p_hash
  ) then return 'duplicate'; end if;
  select exists (
    select 1 from public.push_events e where e.user_id = owner_id and e.amount = p_amount
      and (
        (e.app_package <> p_package and abs(extract(epoch from
          (coalesce(e.posted_at, e.received_at) - coalesce(p_posted_at, now())))) <= 600)
        or (p_posted_at is null and e.app_package = p_package and e.text_hash = p_hash)
      )
  ) into suspect;
  select m.name into item_name from public.merchant_aliases m
    where m.user_id = owner_id and m.raw_merchant = p_merchant;
  item_name := coalesce(item_name, p_merchant);
  insert into public.entries (user_id, date, name, amount, counted_amount, raw_merchant, source, review_status, is_fixed)
  values (owner_id, p_date, item_name, p_amount, p_amount, p_merchant, 'push',
    case when auto_confirm and not suspect then 'confirmed'::public.entry_status else 'pending'::public.entry_status end,
    exists(select 1 from public.fixed_costs f where f.user_id = owner_id and f.name = item_name))
  returning id into new_entry;
  insert into public.push_events (user_id, app_package, posted_at, raw_text, text_hash, amount, entry_id, suspected_duplicate)
  values (owner_id, p_package, p_posted_at, p_text, p_hash, p_amount, new_entry, suspect);
  return case when suspect then 'possible_duplicate' when auto_confirm then 'confirmed' else 'pending' end;
end;
$$;

create function public.confirm_push_entry(p_id bigint, p_name text, p_fixed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(trim(p_name)) not between 1 and 50 or p_name is null then raise exception 'invalid name'; end if;
  update public.entries set name = trim(p_name), is_fixed = coalesce(p_fixed, false), review_status = 'confirmed'
    where id = p_id and user_id = (select auth.uid()) and source = 'push'
      and review_status = 'pending' and trashed_at is null;
  if not found then raise exception 'entry not pending'; end if;
end;
$$;

revoke all on function public.set_push_auto_confirm(boolean), public.confirm_push_entry(bigint, text, boolean)
  from public, anon;
grant execute on function public.set_push_auto_confirm(boolean), public.confirm_push_entry(bigint, text, boolean)
  to authenticated;
revoke all on function public.receive_card_push(uuid, text, timestamptz, text, text, date, text, integer)
  from public, anon, authenticated;
grant execute on function public.receive_card_push(uuid, text, timestamptz, text, text, date, text, integer)
  to service_role;
