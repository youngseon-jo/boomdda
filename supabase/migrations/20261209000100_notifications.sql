-- In-app notifications: reactions (written by triggers), rank and close notices (written by cron with the service role).
-- Recipients read, mark read and delete only their own rows. Nobody inserts from the app.
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('reaction', 'rank', 'close')),
  group_id uuid references public.groups(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete cascade,
  entry_id bigint references public.entries(id) on delete cascade,
  day date,
  value text check (value is null or char_length(value) <= 60),
  title text check (title is null or char_length(title) <= 100),
  body text check (body is null or char_length(body) <= 500),
  url text check (url is null or (url ~ '^/' and char_length(url) <= 200)),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user on public.notifications(user_id, created_at desc);
-- The same reaction by the same person on the same target is one notification, even if toggled again.
create unique index notifications_reaction_once on public.notifications(user_id, actor_id, entry_id, day, value)
  nulls not distinct where kind = 'reaction';

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, delete on public.notifications to service_role;
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "mark own notifications" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own notifications" on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- Entry reaction -> tell the entry's owner (not when reacting to my own entry). Removing it drops the unread notice.
create function public.notify_entry_reaction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if tg_op = 'INSERT' then
    select user_id into owner from public.entries where id = new.entry_id;
    if owner is not null and owner <> new.user_id then
      insert into public.notifications (user_id, kind, group_id, actor_id, entry_id, value)
      values (owner, 'reaction', new.group_id, new.user_id, new.entry_id, new.value)
      on conflict do nothing;
    end if;
    return new;
  end if;
  delete from public.notifications
  where kind = 'reaction' and read_at is null and actor_id = old.user_id and entry_id = old.entry_id and value = old.value;
  return old;
end;
$$;
create trigger entry_reactions_notify after insert or delete on public.entry_reactions
  for each row execute function public.notify_entry_reaction();

-- Day (빵원 card) reaction -> tell the card's owner.
create function public.notify_day_reaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.target_user_id <> new.user_id then
      insert into public.notifications (user_id, kind, group_id, actor_id, day, value)
      values (new.target_user_id, 'reaction', new.group_id, new.user_id, new.day, new.value)
      on conflict do nothing;
    end if;
    return new;
  end if;
  delete from public.notifications
  where kind = 'reaction' and read_at is null and user_id = old.target_user_id and actor_id = old.user_id
    and entry_id is null and day = old.day and value = old.value;
  return old;
end;
$$;
create trigger day_reactions_notify after insert or delete on public.day_reactions
  for each row execute function public.notify_day_reaction();
revoke all on function public.notify_entry_reaction() from public, anon, authenticated;
revoke all on function public.notify_day_reaction() from public, anon, authenticated;

-- My notifications with the names the screen needs. gone = the target can no longer be opened.
create function public.my_notifications() returns table(
  id bigint, kind text, group_id uuid, actor_name text, entry_id bigint, entry_name text, entry_date date,
  day date, value text, title text, body text, url text, created_at timestamptz, read_at timestamptz, gone boolean
) language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, n.group_id, coalesce(gm.nickname, p.nickname), n.entry_id, e.name, e.date,
    n.day, n.value, n.title, n.body, n.url, n.created_at, n.read_at,
    (n.group_id is not null and not exists (
      select 1 from public.group_members me where me.group_id = n.group_id and me.user_id = n.user_id))
      or (n.entry_id is not null and (e.id is null or e.trashed_at is not null))
  from public.notifications n
  left join public.entries e on e.id = n.entry_id
  left join public.group_members gm on gm.group_id = n.group_id and gm.user_id = n.actor_id
  left join public.profiles p on p.id = n.actor_id
  where n.user_id = (select auth.uid())
  order by n.created_at desc, n.id desc
  limit 200;
$$;
revoke all on function public.my_notifications() from public, anon;
grant execute on function public.my_notifications() to authenticated;
