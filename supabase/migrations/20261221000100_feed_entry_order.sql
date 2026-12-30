-- A display-only position, independent of the ledger sequence, date and money.
alter table public.entries add column display_order integer check (display_order is null or display_order >= 0);
grant select (display_order) on public.entries to authenticated;

create function public.reorder_day_entries(p_day date, p_ids bigint[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual bigint[];
begin
  if uid is null or p_day is null or coalesce(cardinality(p_ids),0) < 2 then
    raise exception 'invalid reorder';
  end if;
  -- Concurrent reorder requests for one owner/day serialize.
  perform pg_advisory_xact_lock(hashtextextended(uid::text || p_day::text, 0));
  perform 1 from public.entries
  where user_id = uid and date = p_day and trashed_at is null
  order by id for update;
  select array_agg(id order by id) into actual from public.entries
  where user_id = uid and date = p_day and trashed_at is null;
  if actual is distinct from (select array_agg(id order by id) from unnest(p_ids) id) then
    raise exception 'entries changed';
  end if;
  update public.entries e set display_order = ordered.position - 1
  from unnest(p_ids) with ordinality as ordered(id, position)
  where e.id = ordered.id and e.user_id = uid and e.date = p_day and e.trashed_at is null;
end;
$$;
revoke all on function public.reorder_day_entries(date,bigint[]) from public, anon;
grant execute on function public.reorder_day_entries(date,bigint[]) to authenticated;
