-- Group mates read entries through the API, so the merchant name and card behind a renamed entry were readable too.
-- Column privileges cannot tell owner from mate, so nobody selects them directly; the owner uses my_entry_merchants.
revoke select (raw_merchant, card) on public.entries from authenticated;

-- The name before an edit is hidden for the same reason. Amount, date and kind stay visible: they affect the ranking.
revoke select on public.entry_edits from authenticated;
grant select (id, entry_id, edited_at, old_amount, old_date, old_is_fixed, old_fixed_kind) on public.entry_edits to authenticated;

-- My live entries on the given days, for the duplicate check after a photo read.
create function public.my_entry_merchants(p_dates date[])
returns table (date date, amount integer, name text, raw_merchant text)
language sql stable security definer set search_path = '' as $$
  select e.date, e.amount, e.name, e.raw_merchant from public.entries e
  where e.user_id = (select auth.uid()) and e.date = any (p_dates) and e.trashed_at is null and e.canceled_at is null;
$$;
revoke all on function public.my_entry_merchants(date[]) from public, anon;
grant execute on function public.my_entry_merchants(date[]) to authenticated;
