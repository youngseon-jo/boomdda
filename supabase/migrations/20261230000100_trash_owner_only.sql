-- Trashed records are visible to their owner only; group mates used to be able to read them through the API.
-- entry_edits and entry_cancellations policies look the entry up through this policy, so they follow it.
alter policy "entries: read me + mates" on public.entries
  using (user_id = (select auth.uid()) or (trashed_at is null and public.shares_group_with(user_id)));
alter policy "installments: read me + mates" on public.installments
  using (user_id = (select auth.uid()) or (trashed_at is null and public.shares_group_with(user_id)));
