-- Daily cap on paid photo reads: 100 per user, 500 for the whole app (KST day).
-- No foreign key to auth.users: deleting an account must not lower today's total. Older days are removed on use.
create table public.photo_reads (
  day date not null,
  user_id uuid not null,
  count integer not null,
  primary key (day, user_id)
);
alter table public.photo_reads enable row level security;
revoke all on public.photo_reads from anon, authenticated;

-- Counts one read before the paid call. Returns ok, user_limit or total_limit.
create function public.claim_photo_read() returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  today date;
begin
  if uid is null then raise exception 'not signed in'; end if;
  -- One at a time, so simultaneous requests cannot pass the same total.
  perform pg_advisory_xact_lock(hashtext('claim_photo_read'));
  -- Read the clock after the wait, so a request held over midnight counts toward the new day.
  today := (clock_timestamp() at time zone 'Asia/Seoul')::date;
  delete from public.photo_reads where day < today;
  if coalesce((select r.count from public.photo_reads r where r.day = today and r.user_id = uid), 0) >= 100 then
    return 'user_limit';
  end if;
  if coalesce((select sum(r.count) from public.photo_reads r where r.day = today), 0) >= 500 then
    return 'total_limit';
  end if;
  insert into public.photo_reads as r (day, user_id, count) values (today, uid, 1)
  on conflict (day, user_id) do update set count = r.count + 1;
  return 'ok';
end $$;
revoke execute on function public.claim_photo_read() from public, anon;
grant execute on function public.claim_photo_read() to authenticated;
