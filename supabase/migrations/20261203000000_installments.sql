-- 할부. 부모(installments) 한 줄 + 회차(entries) 여러 줄을 한 번에 만든다.
-- 부모의 상태(취소·휴지통·부분 취소·반영 방식·고정비)가 기준이고, 회차는 recalc_installment가 맞춰 준다.
-- 회차는 일반 수정·취소·부분 취소·휴지통 함수로 금액·날짜·고정비·상태를 바꿀 수 없다 (이름·변론만).
begin;

create type public.installment_mode as enum ('monthly', 'lump');

create table public.installments (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 50),
  total integer not null check (total between 2 and 999999999),
  months smallint not null check (months between 2 and 24),
  mode public.installment_mode not null default 'monthly',
  is_fixed boolean not null default false,
  paid_date date not null,
  canceled_amount integer not null default 0 check (canceled_amount >= 0),
  canceled_at timestamptz,
  trashed_at timestamptz,
  created_at timestamptz not null default now(),
  check (total - canceled_amount >= months)
);
create index installments_user_idx on public.installments (user_id);

alter table public.entries
  add column installment_id bigint references public.installments (id) on delete cascade,
  add column installment_no smallint,
  add constraint entries_installment_pair check ((installment_id is null) = (installment_no is null)),
  add constraint entries_installment_unique unique (installment_id, installment_no);

------------------------------------------------------------
-- Recalculate every 회차 from the parent (one transaction, parent locked by the caller)
------------------------------------------------------------
create function public.recalc_installment(iid bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.installments;
  effective integer;
  per integer;
begin
  select * into p from public.installments where id = iid;
  effective := p.total - p.canceled_amount;
  per := effective / p.months;
  update public.entries e
  set amount = per + case when e.installment_no = 1 then effective % p.months else 0 end,
      is_fixed = p.is_fixed,
      canceled_at = p.canceled_at,
      trashed_at = p.trashed_at,
      counted_amount = case
        when p.canceled_at is not null or p.trashed_at is not null then 0
        when p.mode = 'lump' then case when e.installment_no = 1 then effective else 0 end
        else per + case when e.installment_no = 1 then effective % p.months else 0 end
      end
  where e.installment_id = iid;
end;
$$;

create function public.lock_my_installment(iid bigint) returns public.installments
language plpgsql security definer set search_path = '' as $$
declare
  p public.installments;
begin
  select * into p from public.installments where id = iid and user_id = (select auth.uid()) for update;
  if not found then raise exception 'installment not found'; end if;
  return p;
end;
$$;

------------------------------------------------------------
-- Installment RPCs
------------------------------------------------------------
create function public.add_installment(
  p_date date, p_name text, p_total integer, p_months integer,
  p_mode public.installment_mode default 'monthly', p_is_fixed boolean default false, p_plea text default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  iid bigint;
  k integer;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  insert into public.installments (user_id, name, total, months, mode, is_fixed, paid_date)
  values ((select auth.uid()), trim(p_name), p_total, p_months, coalesce(p_mode, 'monthly'), coalesce(p_is_fixed, false), p_date)
  returning id into iid;
  for k in 1..p_months loop
    insert into public.entries (user_id, date, name, amount, is_fixed, plea, counted_amount, installment_id, installment_no)
    values (
      (select auth.uid()),
      case when k = 1 then p_date else (date_trunc('month', p_date) + make_interval(months => k - 1))::date end,
      trim(p_name), 1, coalesce(p_is_fixed, false),
      case when k = 1 then nullif(trim(p_plea), '') end,
      0, iid, k
    );
  end loop;
  perform public.recalc_installment(iid);
  return iid;
end;
$$;

create function public.set_installment_canceled(p_id bigint, p_canceled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_installment(p_id);
  update public.installments set canceled_at = case when p_canceled then now() end where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

create function public.set_installment_trashed(p_id bigint, p_trashed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_installment(p_id);
  update public.installments set trashed_at = case when p_trashed then now() end where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

-- 부분 취소: 총액에서 빼고 전체 회차를 다시 나눈다 (지난 회차 포함). 회차마다 1원 이상 남아야 한다.
create function public.installment_partial_cancel(p_id bigint, p_amount integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.installments := public.lock_my_installment(p_id);
begin
  if p.canceled_at is not null then raise exception 'installment is canceled'; end if;
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  if p.total - p.canceled_amount - p_amount < p.months then
    raise exception 'too much canceled: cancel the whole installment instead';
  end if;
  update public.installments set canceled_amount = canceled_amount + p_amount where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

create function public.revert_installment_partial_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_installment(p_id);
  update public.installments set canceled_amount = 0 where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

-- 반영 방식 변경: 결제한 달이 아직 진행 중일 때만 (지난달 순위 고정), 취소한 할부는 불가.
create function public.set_installment_mode(p_id bigint, p_mode public.installment_mode) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.installments := public.lock_my_installment(p_id);
begin
  if p.canceled_at is not null then raise exception 'installment is canceled'; end if;
  if date_trunc('month', p.paid_date) < date_trunc('month', (now() at time zone 'Asia/Seoul')::date) then
    raise exception 'the paid month is over';
  end if;
  update public.installments set mode = p_mode where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

create function public.set_installment_fixed(p_id bigint, p_fixed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_installment(p_id);
  update public.installments set is_fixed = p_fixed where id = p_id;
  perform public.recalc_installment(p_id);
end;
$$;

------------------------------------------------------------
-- Lock 회차 against the per-entry functions (name and plea stay editable)
------------------------------------------------------------
create function public.lock_my_plain_entry(eid bigint) returns public.entries
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(eid);
begin
  if e.installment_id is not null then
    raise exception 'installment rows change only through installment functions';
  end if;
  return e;
end;
$$;

-- edit_entry: on a 회차, only the name may change, and it renames the whole installment.
create or replace function public.edit_entry(
  p_id bigint, p_date date, p_name text, p_amount integer, p_is_fixed boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
  canceled_sum integer;
begin
  if e.installment_id is not null then
    if e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then
      raise exception 'installment rows change only through installment functions';
    end if;
    perform public.lock_my_installment(e.installment_id);
    update public.installments set name = trim(p_name) where id = e.installment_id;
    update public.entries set name = trim(p_name), edited_at = now()
    where installment_id = e.installment_id and name is distinct from trim(p_name);
    return;
  end if;
  select coalesce(sum(amount), 0) into canceled_sum
  from public.entry_cancellations where entry_id = p_id and reverted_at is null;
  if p_amount = 0 or (canceled_sum > 0 and p_amount < canceled_sum) then
    raise exception 'amount below partial cancellations';
  end if;
  if e.name is distinct from trim(p_name) or e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then
    insert into public.entry_edits (entry_id, old_name, old_amount, old_date, old_is_fixed)
    values (e.id, e.name, e.amount, e.date, e.is_fixed);
    update public.entries
    set name = trim(p_name), amount = p_amount, date = p_date, is_fixed = p_is_fixed, edited_at = now()
    where id = p_id;
    perform public.recalc_entry(p_id);
  end if;
end;
$$;

create or replace function public.set_entry_canceled(p_id bigint, p_canceled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_plain_entry(p_id);
  update public.entries set canceled_at = case when p_canceled then now() end where id = p_id;
  perform public.recalc_entry(p_id);
end;
$$;

create or replace function public.partial_cancel(p_id bigint, p_amount integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_plain_entry(p_id);
  canceled_sum integer;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  select coalesce(sum(amount), 0) into canceled_sum
  from public.entry_cancellations where entry_id = p_id and reverted_at is null;
  if canceled_sum + p_amount > e.amount then
    raise exception 'partial cancellations exceed the original amount';
  end if;
  insert into public.entry_cancellations (entry_id, amount) values (p_id, p_amount);
  perform public.recalc_entry(p_id);
end;
$$;

create or replace function public.revert_partial_cancel(p_cancel_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eid bigint;
begin
  select entry_id into eid from public.entry_cancellations where id = p_cancel_id;
  perform public.lock_my_plain_entry(eid);
  update public.entry_cancellations set reverted_at = now() where id = p_cancel_id and reverted_at is null;
  perform public.recalc_entry(eid);
end;
$$;

create or replace function public.set_entry_trashed(p_id bigint, p_trashed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_my_plain_entry(p_id);
  update public.entries set trashed_at = case when p_trashed then now() end where id = p_id;
  perform public.recalc_entry(p_id);
end;
$$;

-- recalc_entry must never overwrite a 회차 (its counts come from the parent).
create or replace function public.recalc_entry(eid bigint) returns void
language sql security definer set search_path = '' as $$
  update public.entries e
  set counted_amount = case
    when e.canceled_at is not null or e.trashed_at is not null then 0
    else e.amount - coalesce((
      select sum(c.amount) from public.entry_cancellations c
      where c.entry_id = e.id and c.reverted_at is null
    ), 0)
  end
  where e.id = eid and e.installment_id is null;
$$;

------------------------------------------------------------
-- Totals only count days that have arrived (future 회차 appear on their date)
------------------------------------------------------------
create or replace function public.group_month_totals(gid uuid, from_date date, to_date date)
returns table (user_id uuid, nickname text, avatar_url text, total bigint)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.nickname, p.avatar_url,
    coalesce(sum(e.counted_amount) filter (where not e.is_fixed), 0) as total
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  left join public.entries e
    on e.user_id = m.user_id
   and e.date between from_date and least(to_date, (now() at time zone 'Asia/Seoul')::date)
  where m.group_id = gid and public.is_group_member(gid)
  group by m.user_id, p.nickname, p.avatar_url;
$$;

------------------------------------------------------------
-- Privileges
------------------------------------------------------------
alter table public.installments enable row level security;
revoke all on public.installments from anon, authenticated;
grant select on public.installments to authenticated;
grant select, insert, update, delete on public.installments to service_role;
create policy "installments: read me + mates" on public.installments
  for select to authenticated using (public.shares_group_with(user_id));

grant select (installment_id, installment_no) on public.entries to authenticated;

revoke execute on function
  public.recalc_installment(bigint), public.lock_my_installment(bigint), public.lock_my_plain_entry(bigint),
  public.add_installment(date, text, integer, integer, public.installment_mode, boolean, text),
  public.set_installment_canceled(bigint, boolean), public.set_installment_trashed(bigint, boolean),
  public.installment_partial_cancel(bigint, integer), public.revert_installment_partial_cancel(bigint),
  public.set_installment_mode(bigint, public.installment_mode), public.set_installment_fixed(bigint, boolean)
from public, anon;
revoke execute on function
  public.recalc_installment(bigint), public.lock_my_installment(bigint), public.lock_my_plain_entry(bigint)
from authenticated;
grant execute on function
  public.add_installment(date, text, integer, integer, public.installment_mode, boolean, text),
  public.set_installment_canceled(bigint, boolean), public.set_installment_trashed(bigint, boolean),
  public.installment_partial_cancel(bigint, integer), public.revert_installment_partial_cancel(bigint),
  public.set_installment_mode(bigint, public.installment_mode), public.set_installment_fixed(bigint, boolean)
to authenticated;

commit;
