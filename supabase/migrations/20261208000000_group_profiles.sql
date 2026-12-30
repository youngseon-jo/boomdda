-- 그룹마다 다른 닉네임·프로필 사진·프로필 색 (가계부 기록은 그대로 모든 그룹 공통).
-- group_members 행이 "그 그룹에서 보이는 내 프로필"을 갖는다.
-- profiles는 기본값: 새 그룹을 만들거나 들어갈 때 이 값으로 시작하고, "모든 그룹에 쓰기"를 누르면 함께 바뀐다.

alter table public.group_members
  add column nickname text check (nickname is null or char_length(nickname) between 1 and 20),
  add column avatar_url text check (avatar_url is null or char_length(avatar_url) <= 1000),
  add column profile_color text check (profile_color is null or profile_color ~ '^#[0-9a-f]{6}$');

-- 지금 있는 그룹은 지금 프로필 그대로 시작 (화면상 바뀌는 것 없음).
update public.group_members m
   set nickname = p.nickname, avatar_url = p.avatar_url, profile_color = p.profile_color
  from public.profiles p
 where p.id = m.user_id;

-- 새로 들어가는 그룹은 기본 프로필로 시작.
create or replace function public.group_member_profile_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select coalesce(new.nickname, p.nickname), coalesce(new.avatar_url, p.avatar_url), coalesce(new.profile_color, p.profile_color)
    into new.nickname, new.avatar_url, new.profile_color
    from public.profiles p
   where p.id = new.user_id;
  return new;
end;
$$;

create trigger group_members_profile_defaults
  before insert on public.group_members
  for each row execute function public.group_member_profile_defaults();

-- 이 그룹에서의 내 프로필 한 칸 바꾸기. field: nickname | avatar_url | profile_color. 색·사진은 null이면 지움.
-- group_members에 update 권한을 주지 않고 이 함수로만 바꾼다(그룹·가입일 같은 다른 칸은 못 건드리게).
create or replace function public.set_group_profile(gid uuid, field text, value text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null or not exists (select 1 from public.group_members where group_id = gid and user_id = uid) then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;

  if field = 'nickname' then
    value := trim(value);
    if value is null or char_length(value) not between 1 and 20 then
      raise exception 'nickname must be 1-20 chars' using errcode = '22023';
    end if;
  elsif field = 'avatar_url' then
    if value is not null and (value !~ '^https?://' or char_length(value) > 1000) then
      raise exception 'bad avatar url' using errcode = '22023';
    end if;
  elsif field = 'profile_color' then
    value := lower(value);
    if value is not null and value !~ '^#[0-9a-f]{6}$' then
      raise exception 'bad color' using errcode = '22023';
    end if;
  else
    raise exception 'unknown field' using errcode = '22023';
  end if;

  update public.group_members set
    nickname = case when field = 'nickname' then value else nickname end,
    avatar_url = case when field = 'avatar_url' then value else avatar_url end,
    profile_color = case when field = 'profile_color' then value else profile_color end
  where group_id = gid and user_id = uid;
end;
$$;

-- 이 그룹의 내 프로필을 내 모든 그룹과 기본값(profiles)에 똑같이 적용.
create or replace function public.use_group_profile_everywhere(gid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r record;
begin
  select nickname, avatar_url, profile_color into r
    from public.group_members where group_id = gid and user_id = uid;
  if uid is null or not found then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;
  update public.group_members
     set nickname = r.nickname, avatar_url = r.avatar_url, profile_color = r.profile_color
   where user_id = uid;
  update public.profiles
     set nickname = coalesce(r.nickname, nickname), avatar_url = r.avatar_url, profile_color = r.profile_color
   where id = uid;
end;
$$;

revoke all on function public.set_group_profile(uuid, text, text) from public, anon;
revoke all on function public.use_group_profile_everywhere(uuid) from public, anon;
revoke all on function public.group_member_profile_defaults() from public, anon, authenticated;
grant execute on function public.set_group_profile(uuid, text, text) to authenticated;
grant execute on function public.use_group_profile_everywhere(uuid) to authenticated;

-- 순위·멤버 목록은 그 그룹에서의 이름·사진을 쓴다 (비어 있으면 기본 프로필).
create or replace function public.group_month_totals(gid uuid, from_date date, to_date date)
returns table (user_id uuid, nickname text, avatar_url text, total bigint)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(m.nickname, p.nickname), coalesce(m.avatar_url, p.avatar_url),
    coalesce(sum(e.counted_amount) filter (where not e.is_fixed), 0) as total
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  left join public.entries e
    on e.user_id = m.user_id
   and e.date between from_date and least(to_date, (now() at time zone 'Asia/Seoul')::date)
  where m.group_id = gid and public.is_group_member(gid)
  group by m.user_id, m.nickname, m.avatar_url, p.nickname, p.avatar_url;
$$;
