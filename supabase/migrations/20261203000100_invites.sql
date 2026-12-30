-- 3-1 친구 초대 + 여러 그룹.
-- 기록은 한 번, 경쟁은 그룹마다. 내 지출은 내가 속한 모든 그룹에 똑같이 보인다 (기존 RLS 그대로).
-- 가입 때 자동으로 생긴 혼자짜리 그룹(is_auto)은 다른 그룹에 들어가거나 새 그룹을 만들면 정리한다 (나 혼자일 때만).
-- 그룹을 나갈 때 만든 사람이면 가장 오래된 남은 멤버에게 넘기고, 아무도 없으면 그룹을 지운다.
begin;

alter table public.groups add column is_auto boolean not null default false;
update public.groups g set is_auto = true
where g.name = '붐따들의 모임'
  and (select count(*) from public.group_members m where m.group_id = g.id) = 1;

-- ensure_my_group: the auto solo group is marked so it can be cleaned up later.
create or replace function public.ensure_my_group() returns public.groups
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  select gr.* into g
  from public.groups gr
  join public.group_members m on m.group_id = gr.id
  where m.user_id = (select auth.uid())
  order by gr.is_auto, m.joined_at
  limit 1;
  if not found then
    g := public.create_group('붐따들의 모임');
    update public.groups set is_auto = true where id = g.id returning * into g;
  end if;
  return g;
end;
$$;

-- Remove me from one group: hand over ownership, delete the group if nobody is left.
create function public.leave_one_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
  heir uuid;
begin
  select * into g from public.groups where id = gid for update;
  if not found then return; end if;
  delete from public.group_members where group_id = gid and user_id = (select auth.uid());
  select user_id into heir from public.group_members where group_id = gid order by joined_at limit 1;
  if heir is null then
    delete from public.groups where id = gid;
  elsif g.created_by = (select auth.uid()) then
    update public.groups set created_by = heir where id = gid;
  end if;
end;
$$;

-- Clean up my auto solo groups (only while I'm alone in them).
create function public.drop_my_auto_groups(keep uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  for gid in
    select g.id from public.groups g
    join public.group_members m on m.group_id = g.id and m.user_id = (select auth.uid())
    where g.is_auto and g.id is distinct from keep
      and not exists (select 1 from public.group_members o where o.group_id = g.id and o.user_id <> (select auth.uid()))
  loop
    perform public.leave_one_group(gid);
  end loop;
end;
$$;

drop function public.join_group(text);
create function public.join_group(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  select id into gid from public.groups where invite_code = code;
  if gid is null then raise exception 'invalid invite code'; end if;
  insert into public.group_members (group_id, user_id) values (gid, (select auth.uid())) on conflict do nothing;
  -- Someone joining my auto group makes it a real group.
  update public.groups set is_auto = false where id = gid and is_auto;
  perform public.drop_my_auto_groups(gid);
  return gid;
end;
$$;

-- create_group: an explicitly made group replaces my auto solo group.
create or replace function public.create_group(group_name text) returns public.groups
language plpgsql security definer set search_path = '' as $$
declare
  g public.groups;
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  insert into public.groups (name, created_by) values (trim(group_name), (select auth.uid())) returning * into g;
  insert into public.group_members (group_id, user_id) values (g.id, (select auth.uid()));
  perform public.drop_my_auto_groups(g.id);
  return g;
end;
$$;

create function public.leave_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.group_members where group_id = gid and user_id = (select auth.uid())) then
    raise exception 'not a member';
  end if;
  perform public.leave_one_group(gid);
end;
$$;

-- New invite code (old links stop working). Creator only.
create function public.regenerate_invite_code(gid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  update public.groups set invite_code = code where id = gid and created_by = (select auth.uid());
  if not found then raise exception 'only the group creator can change the invite link'; end if;
  return code;
end;
$$;

-- What the /join page shows before joining.
create function public.invite_preview(code text)
returns table (group_id uuid, name text, members integer, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name,
    (select count(*)::integer from public.group_members m where m.group_id = g.id),
    exists (select 1 from public.group_members m where m.group_id = g.id and m.user_id = (select auth.uid()))
  from public.groups g
  where g.invite_code = code and (select auth.uid()) is not null;
$$;

-- Leaving goes through leave_group (ownership hand-over), not a direct delete.
drop policy "group_members: leave" on public.group_members;
revoke delete on public.group_members from authenticated;

revoke execute on function public.leave_one_group(uuid), public.drop_my_auto_groups(uuid) from public, anon, authenticated;
revoke execute on function
  public.join_group(text), public.leave_group(uuid), public.regenerate_invite_code(uuid), public.invite_preview(text)
from public, anon;
grant execute on function
  public.join_group(text), public.leave_group(uuid), public.regenerate_invite_code(uuid), public.invite_preview(text)
to authenticated;

commit;
