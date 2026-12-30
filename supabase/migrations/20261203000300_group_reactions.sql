insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-emojis', 'group-emojis', false, 262144, array['image/png', 'image/gif']);

create table public.group_emojis (
  id uuid primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  uploader uuid references auth.users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 24),
  ext text not null check (ext in ('png', 'gif')),
  unique (group_id, id)
);
create unique index group_emoji_name on public.group_emojis(group_id, lower(name));
alter table public.group_emojis enable row level security;
revoke all on public.group_emojis from anon, authenticated;
grant select on public.group_emojis to authenticated;
create policy "members read emoji" on public.group_emojis for select to authenticated
  using (public.is_group_member(group_id));
create policy "members download emoji" on storage.objects for select to authenticated
  using (bucket_id = 'group-emojis' and exists (
    select 1 from public.group_emojis e
    where storage.objects.name = e.group_id::text || '/' || e.id::text || '.' || e.ext
      and public.is_group_member(e.group_id)
  ));

create function public.register_group_emoji(gid uuid, eid uuid, actor uuid, label text, extension text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.groups where id = gid for update;
  if not exists (select 1 from public.group_members where group_id = gid and user_id = actor for key share) then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  if (select count(*) from public.group_emojis where group_id = gid) >= 50 then
    raise exception 'Group emoji limit reached' using errcode = 'P0001';
  end if;
  insert into public.group_emojis (id, group_id, uploader, name, ext)
  values (eid, gid, actor, btrim(label), extension);
end;
$$;
revoke all on function public.register_group_emoji(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.register_group_emoji(uuid, uuid, uuid, text, text) to service_role;

create function public.remove_group_emoji(gid uuid, eid uuid)
returns text language sql security definer set search_path = '' as $$
  delete from public.group_emojis e using public.groups g
  where e.id = eid and e.group_id = gid and g.id = gid and public.is_group_member(gid)
    and (e.uploader = auth.uid() or g.created_by = auth.uid())
  returning e.ext;
$$;
revoke all on function public.remove_group_emoji(uuid, uuid) from public, anon;
grant execute on function public.remove_group_emoji(uuid, uuid) to authenticated;

create table public.day_reactions (
  group_id uuid not null,
  target_user_id uuid not null,
  day date not null,
  user_id uuid not null,
  value text not null,
  emoji_id uuid,
  primary key (group_id, target_user_id, day, value, user_id),
  foreign key (group_id, target_user_id) references public.group_members on delete cascade,
  foreign key (group_id, user_id) references public.group_members on delete cascade,
  foreign key (group_id, emoji_id) references public.group_emojis(group_id, id) on delete cascade,
  check ((emoji_id is null and char_length(value) between 1 and 16 and octet_length(value) > char_length(value))
    or (emoji_id is not null and value = 'custom:' || emoji_id::text))
);
create index day_reactions_month on public.day_reactions(group_id, day);
create index day_reactions_emoji on public.day_reactions(group_id, emoji_id) where emoji_id is not null;
create index day_reactions_actor on public.day_reactions(group_id, user_id);
alter table public.day_reactions enable row level security;
revoke all on public.day_reactions from anon, authenticated;

create function public.set_day_reaction(gid uuid, target uuid, on_day date, reaction text, custom_id uuid, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if target = auth.uid() or not public.is_group_member(gid) or not exists (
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
revoke all on function public.set_day_reaction(uuid, uuid, date, text, uuid, boolean) from public, anon;
grant execute on function public.set_day_reaction(uuid, uuid, date, text, uuid, boolean) to authenticated;

create function public.month_day_reactions(gid uuid, from_day date, to_day date)
returns table(target_user_id uuid, day date, value text, count integer, mine boolean)
language sql stable security definer set search_path = '' as $$
  select r.target_user_id, r.day, r.value, count(*)::integer, bool_or(r.user_id = auth.uid())
  from public.day_reactions r
  where r.group_id = gid and public.is_group_member(gid) and r.day between from_day and to_day
    and to_day - from_day between 0 and 30
  group by r.target_user_id, r.day, r.value
  order by r.day, r.target_user_id, r.value;
$$;
revoke all on function public.month_day_reactions(uuid, date, date) from public, anon;
grant execute on function public.month_day_reactions(uuid, date, date) to authenticated;
