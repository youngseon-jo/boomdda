-- 누가먹었어 연동: 금액과 함께 이름도 고치고 되돌린다.
-- 배포 전의 붐따도 그대로 동작한다: p_seen이 없으면 예전 요청으로 보고 이름을 건드리지 않는다.
set local lock_timeout = '3s';

alter table public.nuga_links
  add column original_name text,  -- 연동이 이름을 적기 직전의 이름
  add column applied_name text;   -- 연동이 마지막으로 적은 이름. null = 연동이 바꾸지 않음

drop function public.nuga_apply(text, jsonb, text[]);
drop function public.nuga_revert(text, text[]);
drop function public.nuga_restore(public.nuga_links);

-- 확인 화면에서 본 기록과 다르면 멈춘다. p_seen: {"기록 id": {name, amount}}, null이면 검사하지 않는다.
create function public.nuga_seen(e public.entries, p_seen jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if p_seen is not null and (p_seen -> e.id::text) is distinct from jsonb_build_object('name', e.name, 'amount', e.amount) then
    raise exception 'nuga: stale %', e.name;
  end if;
end;
$$;

-- 고친 금액과 이름은 원래대로, 새로 만든 기록은 휴지통으로. 연동 뒤 손으로 고친 이름은 지킨다.
create function public.nuga_restore(l public.nuga_links, p_seen jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.nuga_expect(l);
begin
  perform public.nuga_seen(e, p_seen);
  if l.original_amount is null then
    if l.applied_amount > 0 then perform public.set_entry_trashed(e.id, true); end if;
  else
    if l.applied_amount = 0 then perform public.set_entry_trashed(e.id, false); end if;
    perform public.edit_entry(e.id, e.date,
      case when e.name = l.applied_name then coalesce(l.original_name, e.name) else e.name end,
      l.original_amount, e.is_fixed);
  end if;
  delete from public.nuga_links where user_id = l.user_id and item = l.item;
end;
$$;

-- p_items: [{item, entry(없으면 null), original, share, name, date, rename(바꿀 이름, 선택)}], p_keep: 모임에 남아 있는 지출 id 전부
create function public.nuga_apply(p_gathering text, p_items jsonb, p_keep text[], p_seen jsonb default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r record;
  l public.nuga_links;
  e public.entries;
  eid bigint;
  want text;
  new_name text;
  changed integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'nuga: too many'; end if;

  -- 모임에서 지운 지출은 원래대로 돌린다.
  for l in select * from public.nuga_links
    where user_id = uid and gathering = p_gathering and not (item = any (p_keep)) for update loop
    perform public.nuga_restore(l, p_seen);
    changed := changed + 1;
  end loop;

  for r in select * from jsonb_to_recordset(p_items)
    as x(item text, entry bigint, original integer, share integer, name text, date date, rename text) loop
    if r.share is null or r.share < 0 or r.share > 100000000 then raise exception 'nuga: invalid amount'; end if;
    if r.rename is not null and (r.rename <> trim(r.rename) or char_length(r.rename) not between 1 and 20) then
      raise exception 'nuga: invalid name';
    end if;
    select * into l from public.nuga_links where user_id = uid and item = r.item for update;
    if found then
      -- 결제한 사람이 바뀌면 고칠 대상이 달라진다. 먼저 되돌려야 한다.
      if (l.original_amount is null) <> (r.entry is null) or (r.entry is not null and r.entry <> l.entry_id)
        or (r.entry is not null and r.original is distinct from l.original_amount) then
        raise exception 'nuga: mismatch %', r.name;
      end if;
      e := public.nuga_expect(l);
      perform public.nuga_seen(e, p_seen);
      -- 이름 규칙은 lib/nuga-link.ts의 nextName과 같아야 한다.
      new_name := e.name;
      -- 새로 만든 기록은 모임의 이름을 따른다. 이 기능 전에 만든 기록(applied_name 없음)은 그대로 둔다.
      want := case when l.original_amount is not null then r.rename when l.applied_name is not null then trim(r.name) end;
      if p_seen is null then
        null;
      elsif want is not null and want is distinct from l.applied_name then
        if e.name is distinct from l.applied_name then l.original_name := e.name; end if;
        l.applied_name := want;
        new_name := want;
      elsif want is null and l.applied_name is not null then
        if e.name = l.applied_name then new_name := coalesce(l.original_name, e.name); end if;
        l.applied_name := null;
        l.original_name := null;
      end if;
      if r.share <> l.applied_amount or new_name <> e.name then
        if l.applied_amount = 0 and r.share > 0 then perform public.set_entry_trashed(e.id, false); end if;
        -- 휴지통에는 원래 금액으로 넣어 둔다.
        perform public.edit_entry(e.id, e.date, new_name,
          case when r.share > 0 then r.share else coalesce(l.original_amount, e.amount) end, e.is_fixed);
        if l.applied_amount > 0 and r.share = 0 then perform public.set_entry_trashed(e.id, true); end if;
        changed := changed + 1;
      end if;
      update public.nuga_links set applied_amount = r.share, gathering = p_gathering,
        original_name = l.original_name, applied_name = l.applied_name where user_id = uid and item = r.item;
      continue;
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
      perform public.nuga_seen(e, p_seen);
      perform public.edit_entry(e.id, e.date, coalesce(r.rename, e.name),
        case when r.share > 0 then r.share else e.amount end, e.is_fixed);
      if r.share = 0 then perform public.set_entry_trashed(e.id, true); end if;
      insert into public.nuga_links (user_id, item, gathering, entry_id, original_amount, applied_amount, original_name, applied_name)
      values (uid, r.item, p_gathering, e.id, r.original, r.share, case when r.rename is not null then e.name end, r.rename);
    elsif r.share > 0 then
      eid := public.add_entry(r.date, r.name, r.share);
      insert into public.nuga_links (user_id, item, gathering, entry_id, original_amount, applied_amount, applied_name)
      values (uid, r.item, p_gathering, eid, null, r.share, trim(r.name));
    else
      continue;
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

-- 손으로 금액을 바꾼 기록이 있으면 전부 멈춘다.
create function public.nuga_revert(p_gathering text, p_keep text[], p_seen jsonb default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  l public.nuga_links;
  changed integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  for l in select * from public.nuga_links
    where user_id = uid and (gathering = p_gathering or item = any (p_keep)) for update loop
    perform public.nuga_restore(l, p_seen);
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

revoke all on function public.nuga_seen(public.entries, jsonb), public.nuga_restore(public.nuga_links, jsonb) from public, anon, authenticated;
revoke all on function public.nuga_apply(text, jsonb, text[], jsonb), public.nuga_revert(text, text[], jsonb) from public, anon;
grant execute on function public.nuga_apply(text, jsonb, text[], jsonb), public.nuga_revert(text, text[], jsonb) to authenticated;
