-- Suppress near-simultaneous, same-merchant alerts before creating an entry.
create function public.card_push_merchant_key(merchant text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(
    regexp_replace(
      regexp_replace(lower(translate(merchant, chr(8203)||chr(8206)||chr(8207)||chr(65279), '')),
        '^[^|]*(카드|pay)[[:space:]]*[|][[:space:]]*', '', 'i'),
      '[(]주[)]|㈜|주식회사', '', 'g'),
    '[[:space:][:punct:]]', '', 'g');
$$;
revoke all on function public.card_push_merchant_key(text) from public, anon, authenticated;

create or replace function public.receive_card_push(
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

  -- Different apps often describe the same payment with a card prefix or directional marks.
  -- The account token row is locked above, so simultaneous deliveries are serialized.
  if exists (
    select 1 from public.push_events e
    where e.user_id = owner_id and e.app_package <> p_package
      and e.kind = case when p_cancel then 'cancel' else 'purchase' end
      and e.amount = p_amount
      and abs(extract(epoch from (coalesce(e.posted_at, e.received_at) - seen_at))) <= 30
      and public.card_push_merchant_key(p_merchant) <> ''
      and public.card_push_merchant_key(e.merchant) = public.card_push_merchant_key(p_merchant)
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

