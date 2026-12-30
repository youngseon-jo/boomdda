-- Card alerts: (1) the same alert re-posted within 10 seconds is a resend, (2) cancel alerts
-- wait in the inbox linked to the purchase they reverse, instead of being dropped.

alter table public.push_events
  add column kind text not null default 'purchase' check (kind in ('purchase', 'cancel')),
  add column merchant text check (char_length(merchant) <= 50),
  add column target_entry_id bigint references public.entries(id) on delete set null,
  add column resolved_at timestamptz;
create index push_events_open_cancels on public.push_events(user_id) where kind = 'cancel' and resolved_at is null;

drop function public.receive_card_push(uuid, text, timestamptz, text, text, date, text, integer);

create function public.receive_card_push(
  p_token uuid, p_package text, p_posted_at timestamptz, p_text text, p_hash text,
  p_date date, p_merchant text, p_amount integer, p_cancel boolean default false
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  auto_confirm boolean;
  suspect boolean;
  item_name text;
  new_entry bigint;
  target bigint;
  seen_at timestamptz := coalesce(p_posted_at, now());
begin
  select w.user_id, w.auto_confirm into owner_id, auto_confirm
  from public.webhook_tokens w where w.token = p_token for update;
  if not found then return 'unauthorized'; end if;
  -- Card apps re-post one alert a few ms apart with a new timestamp: same text within 10s = resend.
  if exists (
    select 1 from public.push_events e where e.user_id = owner_id and e.app_package = p_package
      and e.text_hash = p_hash
      and abs(extract(epoch from (coalesce(e.posted_at, e.received_at) - seen_at))) <= 10
  ) then return 'duplicate'; end if;

  if coalesce(p_cancel, false) then
    -- Latest live plain entry from the same merchant that can absorb this amount; exact amount first.
    select x.id into target from public.entries x
      where x.user_id = owner_id and x.raw_merchant = p_merchant and x.installment_id is null
        and x.canceled_at is null and x.trashed_at is null and x.counted_amount >= p_amount
        and x.date between p_date - 90 and p_date
      order by (x.counted_amount = p_amount) desc, x.date desc, x.id desc limit 1;
    insert into public.push_events (user_id, app_package, posted_at, raw_text, text_hash, amount, kind, merchant, target_entry_id)
    values (owner_id, p_package, p_posted_at, p_text, p_hash, p_amount, 'cancel', p_merchant, target);
    return 'cancel_pending';
  end if;

  select exists (
    select 1 from public.push_events e where e.user_id = owner_id and e.kind = 'purchase' and e.amount = p_amount
      and abs(extract(epoch from (coalesce(e.posted_at, e.received_at) - seen_at))) <= 600
      and (e.app_package <> p_package or e.text_hash = p_hash)
  ) into suspect;
  select m.name into item_name from public.merchant_aliases m
    where m.user_id = owner_id and m.raw_merchant = p_merchant;
  item_name := coalesce(item_name, p_merchant);
  insert into public.entries (user_id, date, name, amount, counted_amount, raw_merchant, source, review_status, is_fixed)
  values (owner_id, p_date, item_name, p_amount, p_amount, p_merchant, 'push',
    case when auto_confirm and not suspect then 'confirmed'::public.entry_status else 'pending'::public.entry_status end,
    exists(select 1 from public.fixed_costs f where f.user_id = owner_id and f.name = item_name))
  returning id into new_entry;
  insert into public.push_events (user_id, app_package, posted_at, raw_text, text_hash, amount, entry_id, suspected_duplicate, merchant)
  values (owner_id, p_package, p_posted_at, p_text, p_hash, p_amount, new_entry, suspect, p_merchant);
  return case when suspect then 'possible_duplicate' when auto_confirm then 'confirmed' else 'pending' end;
end;
$$;
revoke all on function public.receive_card_push(uuid, text, timestamptz, text, text, date, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.receive_card_push(uuid, text, timestamptz, text, text, date, text, integer, boolean) to service_role;

-- Apply a cancel alert: a still-pending purchase goes to the trash (it was never registered);
-- a registered one is canceled in full, or partially when the alert is smaller.
create function public.apply_push_cancel(p_event bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ev public.push_events;
  e public.entries;
begin
  select * into ev from public.push_events
    where id = p_event and user_id = (select auth.uid()) and kind = 'cancel' and resolved_at is null
    for update;
  if not found then raise exception 'cancel alert not open'; end if;
  if ev.target_entry_id is null then raise exception 'no purchase to cancel'; end if;
  e := public.lock_my_plain_entry(ev.target_entry_id);
  if e.trashed_at is not null or e.canceled_at is not null then raise exception 'purchase already removed'; end if;
  if e.review_status = 'pending' and ev.amount = e.counted_amount then
    perform public.set_entry_trashed(e.id, true);
  elsif ev.amount = e.counted_amount then
    perform public.set_entry_canceled(e.id, true);
  else
    perform public.partial_cancel(e.id, ev.amount);
  end if;
  update public.push_events set resolved_at = now() where id = p_event;
end;
$$;

create function public.dismiss_push_cancel(p_event bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.push_events set resolved_at = now()
    where id = p_event and user_id = (select auth.uid()) and kind = 'cancel' and resolved_at is null;
  if not found then raise exception 'cancel alert not open'; end if;
end;
$$;

revoke all on function public.apply_push_cancel(bigint) from public, anon;
revoke all on function public.dismiss_push_cancel(bigint) from public, anon;
grant execute on function public.apply_push_cancel(bigint) to authenticated;
grant execute on function public.dismiss_push_cancel(bigint) to authenticated;
