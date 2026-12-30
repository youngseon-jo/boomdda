-- Inbox bank tab: let the user fix the amount before registering a withdrawal (e.g. only part of it was spending).
drop function if exists public.resolve_bank_withdrawal(bigint, boolean, text);

create function public.resolve_bank_withdrawal(p_event bigint, p_register boolean, p_name text, p_amount integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  alert public.push_events;
  entry bigint;
  item_name text := trim(p_name);
  item_amount integer;
begin
  select * into alert from public.push_events
    where id = p_event and user_id = (select auth.uid()) and kind = 'withdrawal' and resolved_at is null
    for update;
  if not found then return; end if;
  if p_register then
    item_amount := coalesce(p_amount, alert.amount);
    if item_name is null or char_length(item_name) not between 1 and 50 then
      raise exception 'invalid withdrawal name';
    end if;
    if item_amount not between 1 and 999999999 then
      raise exception 'invalid withdrawal amount';
    end if;
    insert into public.entries (user_id, date, name, amount, counted_amount, raw_merchant, source, review_status, is_fixed)
    values (alert.user_id, (coalesce(alert.posted_at, alert.received_at) at time zone 'Asia/Seoul')::date,
      item_name, item_amount, item_amount, alert.merchant, 'push', 'confirmed',
      exists(select 1 from public.fixed_costs f where f.user_id = alert.user_id and f.name = item_name))
    returning id into entry;
  end if;
  update public.push_events set entry_id = entry, resolved_at = now() where id = alert.id;
end;
$$;

revoke all on function public.resolve_bank_withdrawal(bigint, boolean, text, integer) from public, anon;
grant execute on function public.resolve_bank_withdrawal(bigint, boolean, text, integer) to authenticated;
