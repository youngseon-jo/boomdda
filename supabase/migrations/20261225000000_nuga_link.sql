-- 누가먹었어(정산 앱) 연동: 내 몫만 남기도록 지출 금액을 고치고, 되돌린다.
-- 추가만 한다. 기존 표와 함수는 바꾸지 않는다.

create table public.nuga_links (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item text not null check (char_length(item) between 1 and 30),        -- 누가먹었어 지출 id
  gathering text not null check (char_length(gathering) between 1 and 40),
  entry_id bigint not null references public.entries (id) on delete cascade,
  original_amount integer,                                             -- null = 연동이 새로 만든 기록
  applied_amount integer not null check (applied_amount >= 0),         -- 0 = 휴지통에 둔 상태
  created_at timestamptz not null default now(),
  primary key (user_id, item),
  unique (user_id, entry_id)
);
alter table public.nuga_links enable row level security;
create policy nuga_links_select_own on public.nuga_links for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.nuga_links from anon, authenticated;
grant select on public.nuga_links to authenticated;

-- 연결된 기록이 연동이 남긴 상태 그대로인지 확인하고 돌려준다. 그사이 바뀌었으면 덮어쓰지 않는다.
create function public.nuga_expect(l public.nuga_links) returns public.entries
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(l.entry_id);
begin
  if e.installment_id is not null or e.canceled_at is not null
    or exists (select 1 from public.entry_cancellations where entry_id = e.id and reverted_at is null)
    or (l.applied_amount = 0) <> (e.trashed_at is not null)
    or (l.applied_amount > 0 and e.amount <> l.applied_amount)
    or (l.applied_amount = 0 and l.original_amount is not null and e.amount <> l.original_amount) then
    raise exception 'nuga: changed %', e.name;
  end if;
  return e;
end;
$$;

-- p_items: [{item, entry(없으면 null), original, share, name, date}], p_keep: 모임에 남아 있는 지출 id 전부
create function public.nuga_apply(p_gathering text, p_items jsonb, p_keep text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r record;
  l public.nuga_links;
  e public.entries;
  eid bigint;
  changed integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'nuga: too many'; end if;

  -- 모임에서 지운 지출은 원래대로 돌린다.
  for l in select * from public.nuga_links
    where user_id = uid and gathering = p_gathering and not (item = any (p_keep)) for update loop
    perform public.nuga_restore(l);
    changed := changed + 1;
  end loop;

  for r in select * from jsonb_to_recordset(p_items)
    as x(item text, entry bigint, original integer, share integer, name text, date date) loop
    if r.share is null or r.share < 0 or r.share > 100000000 then raise exception 'nuga: invalid amount'; end if;
    select * into l from public.nuga_links where user_id = uid and item = r.item for update;
    if found then
      -- 결제한 사람이 바뀌면 고칠 대상이 달라진다. 먼저 되돌려야 한다.
      if (l.original_amount is null) <> (r.entry is null) or (r.entry is not null and r.entry <> l.entry_id)
        or (r.entry is not null and r.original is distinct from l.original_amount) then
        raise exception 'nuga: mismatch %', r.name;
      end if;
      e := public.nuga_expect(l);
      if r.share = l.applied_amount then
        update public.nuga_links set gathering = p_gathering where user_id = uid and item = r.item;
        continue;
      end if;
      if r.share = 0 then
        -- 휴지통에는 원래 금액으로 넣어 둔다.
        if l.original_amount is not null then
          perform public.edit_entry(e.id, e.date, e.name, l.original_amount, e.is_fixed);
        end if;
        perform public.set_entry_trashed(e.id, true);
      else
        if l.applied_amount = 0 then perform public.set_entry_trashed(e.id, false); end if;
        perform public.edit_entry(e.id, e.date, e.name, r.share, e.is_fixed);
      end if;
      update public.nuga_links set applied_amount = r.share, gathering = p_gathering where user_id = uid and item = r.item;
    elsif r.entry is not null then
      e := public.lock_my_entry(r.entry);
      if exists (select 1 from public.nuga_links where user_id = uid and entry_id = r.entry) then
        raise exception 'nuga: linked %', e.name;
      end if;
      if e.installment_id is not null or e.is_fixed or e.canceled_at is not null or e.trashed_at is not null
        or exists (select 1 from public.entry_cancellations where entry_id = e.id and reverted_at is null)
        or e.amount is distinct from r.original or e.amount <= 0 then
        raise exception 'nuga: changed %', e.name;
      end if;
      if r.share = 0 then
        perform public.set_entry_trashed(e.id, true);
      else
        perform public.edit_entry(e.id, e.date, e.name, r.share, e.is_fixed);
      end if;
      insert into public.nuga_links (user_id, item, gathering, entry_id, original_amount, applied_amount)
      values (uid, r.item, p_gathering, e.id, r.original, r.share);
    elsif r.share > 0 then
      eid := public.add_entry(r.date, r.name, r.share);
      insert into public.nuga_links (user_id, item, gathering, entry_id, original_amount, applied_amount)
      values (uid, r.item, p_gathering, eid, null, r.share);
    else
      continue;
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

-- 고친 금액은 원래대로, 새로 만든 기록은 휴지통으로. 손으로 바꾼 기록이 있으면 전부 멈춘다.
create function public.nuga_restore(l public.nuga_links) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.nuga_expect(l);
begin
  if l.original_amount is null then
    if l.applied_amount > 0 then perform public.set_entry_trashed(e.id, true); end if;
  elsif l.applied_amount = 0 then
    perform public.set_entry_trashed(e.id, false);
  else
    perform public.edit_entry(e.id, e.date, e.name, l.original_amount, e.is_fixed);
  end if;
  delete from public.nuga_links where user_id = l.user_id and item = l.item;
end;
$$;

create function public.nuga_revert(p_gathering text, p_keep text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  l public.nuga_links;
  changed integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  for l in select * from public.nuga_links
    where user_id = uid and (gathering = p_gathering or item = any (p_keep)) for update loop
    perform public.nuga_restore(l);
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

revoke all on function public.nuga_expect(public.nuga_links), public.nuga_restore(public.nuga_links) from public, anon, authenticated;
revoke all on function public.nuga_apply(text, jsonb, text[]), public.nuga_revert(text, text[]) from public, anon;
grant execute on function public.nuga_apply(text, jsonb, text[]), public.nuga_revert(text, text[]) to authenticated;
