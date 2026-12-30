-- 그룹 이름 바꾸기 (만든 사람만). 이름을 바꾸거나 잔소리봇 이미지를 정하면 "직접 꾸민 그룹"이라
-- 자동 혼자 그룹(is_auto)에서 빠진다 → 다른 그룹에 들어가도 정리되지 않는다.
begin;

create function public.rename_group(gid uuid, new_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.groups set name = trim(new_name), is_auto = false
  where id = gid and created_by = (select auth.uid());
  if not found then raise exception 'only the group creator can rename the group'; end if;
end;
$$;

create or replace function public.set_group_bot_image(gid uuid, url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.groups set bot_image_url = nullif(url, ''), is_auto = is_auto and nullif(url, '') is null
  where id = gid and created_by = (select auth.uid());
  if not found then
    raise exception 'only the group creator can change the bot image';
  end if;
end;
$$;

revoke execute on function public.rename_group(uuid, text) from public, anon;
grant execute on function public.rename_group(uuid, text) to authenticated;

commit;
