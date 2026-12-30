create or replace function public.set_day_reaction(gid uuid, target uuid, on_day date, reaction text, custom_id uuid, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_group_member(gid) or not exists (
    select 1 from public.group_members where group_id = gid and user_id = target
  ) then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  if not enabled then
    delete from public.day_reactions
    where group_id = gid and target_user_id = target and day = on_day and value = reaction and user_id = auth.uid();
    return;
  end if;
  if on_day > (now() at time zone 'Asia/Seoul')::date or not (
    exists (select 1 from public.entries where user_id = target and date = on_day and trashed_at is null)
    or exists (select 1 from public.day_closes where user_id = target and date = on_day)
  ) then
    raise exception 'Day unavailable' using errcode = '42501';
  end if;
  insert into public.day_reactions (group_id, target_user_id, day, user_id, value, emoji_id)
  values (gid, target, on_day, auth.uid(), reaction, custom_id) on conflict do nothing;
end;
$$;
