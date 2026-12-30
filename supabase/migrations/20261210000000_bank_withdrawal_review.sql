alter table public.push_events drop constraint push_events_kind_check;
alter table public.push_events add constraint push_events_kind_check
  check (kind in ('purchase', 'cancel', 'withdrawal'));
create index push_events_open_withdrawals on public.push_events(user_id)
  where kind = 'withdrawal' and resolved_at is null;

create function public.receive_bank_withdrawal(
  p_token uuid, p_package text, p_posted_at timestamptz, p_hash text, p_merchant text, p_amount integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  seen_at timestamptz := coalesce(p_posted_at, now());
begin
  select user_id into owner_id from public.webhook_tokens where token = p_token for update;
  if not found then return 'unauthorized'; end if;
  if exists (
    select 1 from public.push_events e where e.user_id = owner_id and e.app_package = p_package
      and e.text_hash = p_hash and abs(extract(epoch from (coalesce(e.posted_at, e.received_at) - seen_at))) <= 10
  ) then return 'duplicate'; end if;
  insert into public.push_events (user_id, app_package, posted_at, raw_text, text_hash, amount, kind, merchant)
    values (owner_id, p_package, p_posted_at, '', p_hash, p_amount, 'withdrawal', p_merchant);
  return 'pending';
end;
$$;

create function public.resolve_bank_withdrawal(p_event bigint, p_register boolean, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  alert public.push_events;
  entry bigint;
  item_name text := trim(p_name);
begin
  select * into alert from public.push_events
    where id = p_event and user_id = (select auth.uid()) and kind = 'withdrawal' and resolved_at is null
    for update;
  if not found then return; end if;
  if p_register then
    if item_name is null or char_length(item_name) not between 1 and 50 then
      raise exception 'invalid withdrawal name';
    end if;
    insert into public.entries (user_id, date, name, amount, counted_amount, raw_merchant, source, review_status, is_fixed)
    values (alert.user_id, (coalesce(alert.posted_at, alert.received_at) at time zone 'Asia/Seoul')::date,
      item_name, alert.amount, alert.amount, alert.merchant, 'push', 'confirmed',
      exists(select 1 from public.fixed_costs f where f.user_id = alert.user_id and f.name = item_name))
    returning id into entry;
  end if;
  update public.push_events set entry_id = entry, resolved_at = now() where id = alert.id;
end;
$$;

revoke all on function public.receive_bank_withdrawal(uuid, text, timestamptz, text, text, integer) from public, anon, authenticated;
grant execute on function public.receive_bank_withdrawal(uuid, text, timestamptz, text, text, integer) to service_role;
revoke all on function public.resolve_bank_withdrawal(bigint, boolean, text) from public, anon;
grant execute on function public.resolve_bank_withdrawal(bigint, boolean, text) to authenticated;
