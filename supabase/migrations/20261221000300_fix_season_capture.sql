create or replace function public.capture_closed_season(uid uuid, day date) returns void
language plpgsql security definer set search_path = '' as $$
declare gid uuid;
  season_start date := date_trunc('month',day)::date;
begin
  if uid is null or day is null or season_start >= date_trunc('month',timezone('Asia/Seoul',now()))::date then return; end if;
  for gid in select group_id from public.group_members where user_id=uid order by group_id loop
    -- Serialize changes for this group and season until commit.
    perform pg_advisory_xact_lock(hashtextextended('season:' || gid::text || season_start::text,0));
    if not exists (select 1 from public.season_rank_changes_pending p where p.transaction_id=txid_current() and p.group_id=gid and p.month_start=season_start) then
      insert into public.season_rank_changes_pending values(txid_current(),gid,season_start,public.closed_season_ranks(gid,season_start));
    end if;
  end loop;
end;
$$;
