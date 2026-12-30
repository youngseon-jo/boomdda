create or replace function public.set_entry_fixed_kind(p_id bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
begin
  if p_kind is not null and p_kind not in ('survival', 'choice') then raise exception 'invalid fixed kind'; end if;
  if e.fixed_kind is not distinct from p_kind then return; end if;
  if e.installment_id is not null then
    perform public.lock_my_installment(e.installment_id);
    update public.installments set fixed_kind = p_kind, is_fixed = coalesce(p_kind = 'survival', false) where id = e.installment_id;
    update public.entries set fixed_kind = p_kind, edited_at = now() where installment_id = e.installment_id;
    perform public.recalc_installment(e.installment_id);
  else
    insert into public.entry_edits(entry_id, old_name, old_amount, old_date, old_is_fixed, old_fixed_kind)
    values(e.id, e.name, e.amount, e.date, e.is_fixed, e.fixed_kind);
    update public.entries set fixed_kind = p_kind, is_fixed = coalesce(p_kind = 'survival', false), edited_at = now() where id = p_id;
  end if;
end;
$$;
create or replace function public.edit_entry_classified(p_id bigint, p_date date, p_name text, p_amount integer, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.entries := public.lock_my_entry(p_id);
begin
  if e.fixed_kind is distinct from p_kind then
    perform public.set_entry_fixed_kind(p_id,p_kind);
  end if;
  perform public.edit_entry(p_id,p_date,p_name,p_amount,coalesce(p_kind = 'survival', false));
end;
$$;
create or replace function public.apply_fixed_kind_scope(p_name text, p_kind text, p_from date, p_to date, p_future boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  e record;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_kind is not null and p_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
  if p_from is not null then
    for e in select distinct on (coalesce(installment_id, -id)) id from public.entries
      where user_id = uid and name = trim(p_name) and fixed_kind is distinct from p_kind
      and date >= p_from and (p_to is null or date <= p_to)
      and trashed_at is null and canceled_at is null
      order by coalesce(installment_id, -id), id
    loop
      perform public.set_entry_fixed_kind(e.id, p_kind);
    end loop;
  end if;
  if p_future then
    if p_kind is null then
      delete from public.fixed_costs where user_id = uid and name = trim(p_name);
    else
      insert into public.fixed_costs(user_id,name,fixed_kind) values(uid,trim(p_name),p_kind)
      on conflict(user_id,name) do update set fixed_kind = excluded.fixed_kind;
    end if;
  end if;
end;
$$;

-- A historical review affects only the selected month; current-month review keeps its future name rule.
create function public.review_fixed_kinds_for_month(p_rows jsonb, p_month date) returns void
language plpgsql security definer set search_path = '' as $$
declare item record;
  month_start date := date_trunc('month',p_month)::date;
  current_start date := date_trunc('month',timezone('Asia/Seoul',now()))::date;
begin
  if auth.uid() is null or p_month is null or month_start > current_start then raise exception 'invalid review month'; end if;
  if jsonb_array_length(p_rows) not between 1 and 200 then raise exception 'invalid review size'; end if;
  for item in select * from jsonb_to_recordset(p_rows) as x(name text, kind text) loop
    if item.kind is null or item.kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
    perform public.apply_fixed_kind_scope(item.name,item.kind,month_start,
      case when month_start < current_start then (month_start + interval '1 month - 1 day')::date end,
      month_start = current_start);
  end loop;
end;
$$;
revoke all on function public.review_fixed_kinds_for_month(jsonb,date) from public, anon;
grant execute on function public.review_fixed_kinds_for_month(jsonb,date) to authenticated;

-- Same eligibility and ranking as the closed-season UI: every required day has a
-- confirmed, uncanceled record or an explicit close; competition spend excludes survival costs.
create function public.closed_season_ranks(gid uuid, month_start date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (select (month_start + interval '1 month - 1 day')::date as last_day),
  eligible as (
    select gm.user_id from public.group_members gm cross join bounds b
    where gm.group_id = gid
      and ((gm.joined_at at time zone 'Asia/Seoul')::date <= b.last_day or exists (
        select 1 from public.entries e where e.user_id = gm.user_id and e.date between month_start and b.last_day
          and e.trashed_at is null and e.canceled_at is null and e.review_status <> 'pending'
        union all select 1 from public.day_closes c where c.user_id = gm.user_id and c.date between month_start and b.last_day))
      and not exists (
        select 1 from generate_series(
          case when (gm.joined_at at time zone 'Asia/Seoul')::date between month_start and b.last_day
            then (gm.joined_at at time zone 'Asia/Seoul')::date else month_start end,
          b.last_day, interval '1 day') d
        where not exists (select 1 from public.day_closes c where c.user_id = gm.user_id and c.date = d::date)
          and not exists (select 1 from public.entries e where e.user_id = gm.user_id and e.date = d::date
            and e.trashed_at is null and e.canceled_at is null and e.review_status <> 'pending'))
  ), totals as (
    select p.user_id, coalesce(sum(e.counted_amount) filter (where not e.is_fixed),0) as total
    from eligible p cross join bounds b left join public.entries e on e.user_id=p.user_id and e.date between month_start and b.last_day
    group by p.user_id
  ), ranked as (select user_id, rank() over (order by total) as position from totals)
  select coalesce(jsonb_object_agg(user_id::text,position),'{}'::jsonb) from ranked;
$$;
revoke all on function public.closed_season_ranks(uuid,date) from public, anon, authenticated;

-- Capture each affected group's original board once per transaction. Compare only at
-- transaction end, after all rows (including installment recalc) have settled.
create table public.season_rank_changes_pending (
  transaction_id bigint not null,
  group_id uuid not null,
  month_start date not null,
  before_ranks jsonb not null,
  primary key(transaction_id,group_id,month_start)
);
alter table public.season_rank_changes_pending enable row level security;
revoke all on public.season_rank_changes_pending from public, anon, authenticated;

create function public.capture_closed_season(uid uuid, day date) returns void
language plpgsql security definer set search_path = '' as $$
declare gid uuid;
  month_start date := date_trunc('month',day)::date;
begin
  if uid is null or day is null or month_start >= date_trunc('month',timezone('Asia/Seoul',now()))::date then return; end if;
  for gid in select group_id from public.group_members where user_id=uid order by group_id loop
    -- Serialize changes for this group and season until commit.
    perform pg_advisory_xact_lock(hashtextextended('season:' || gid::text || month_start::text,0));
    if not exists (select 1 from public.season_rank_changes_pending p where p.transaction_id=txid_current() and p.group_id=gid and p.month_start=capture_closed_season.month_start) then
      insert into public.season_rank_changes_pending values(txid_current(),gid,month_start,public.closed_season_ranks(gid,month_start));
    end if;
  end loop;
end;
$$;
revoke all on function public.capture_closed_season(uuid,date) from public, anon, authenticated;

create function public.capture_entry_season_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.user_id = new.user_id and old.date = new.date and old.counted_amount = new.counted_amount
    and old.is_fixed = new.is_fixed and old.fixed_kind is not distinct from new.fixed_kind and old.trashed_at is not distinct from new.trashed_at
    and old.canceled_at is not distinct from new.canceled_at and old.review_status = new.review_status then return new; end if;
  if tg_op <> 'INSERT' then perform public.capture_closed_season(old.user_id,old.date); end if;
  if tg_op <> 'DELETE' then perform public.capture_closed_season(new.user_id,new.date); return new; end if;
  return old;
end;
$$;
create trigger capture_entry_season before insert or update or delete on public.entries
for each row execute function public.capture_entry_season_trigger();
revoke all on function public.capture_entry_season_trigger() from public, anon, authenticated;

create function public.capture_close_season_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then perform public.capture_closed_season(old.user_id,old.date); end if;
  if tg_op <> 'DELETE' then perform public.capture_closed_season(new.user_id,new.date); return new; end if;
  return old;
end;
$$;
create trigger capture_close_season before insert or update or delete on public.day_closes
for each row execute function public.capture_close_season_trigger();
revoke all on function public.capture_close_season_trigger() from public, anon, authenticated;

create function public.notify_changed_closed_season() returns trigger
language plpgsql security definer set search_path = '' as $$
declare after_ranks jsonb;
  month_label text := extract(year from new.month_start)::int || '년 ' || extract(month from new.month_start)::int || '월';
begin
  after_ranks := public.closed_season_ranks(new.group_id,new.month_start);
  if new.before_ranks <> '{}'::jsonb and new.before_ranks is distinct from after_ranks then
    insert into public.notifications(user_id,kind,group_id,day,title,body,url)
    select gm.user_id,'rank',new.group_id,new.month_start,month_label || ' 시즌 순위가 바뀌었어요!',
      '‘' || g.name || '’의 지출 기록이 변경됐어요. 시즌 결과를 다시 확인해 보세요.',
      '/season?month=' || to_char(new.month_start,'YYYY-MM')
    from public.group_members gm join public.groups g on g.id=gm.group_id where gm.group_id=new.group_id;
  end if;
  delete from public.season_rank_changes_pending p where p.transaction_id=new.transaction_id and p.group_id=new.group_id and p.month_start=new.month_start;
  return null;
end;
$$;
create constraint trigger notify_changed_closed_season after insert on public.season_rank_changes_pending
  deferrable initially deferred for each row execute function public.notify_changed_closed_season();
revoke all on function public.notify_changed_closed_season() from public, anon, authenticated;
