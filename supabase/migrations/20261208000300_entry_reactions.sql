create table public.entry_reactions (
  group_id uuid not null,
  entry_id bigint not null references public.entries(id) on delete cascade,
  user_id uuid not null,
  value text not null,
  emoji_id uuid,
  primary key (group_id, entry_id, value, user_id),
  foreign key (group_id, user_id) references public.group_members on delete cascade,
  foreign key (group_id, emoji_id) references public.group_emojis(group_id, id) on delete cascade,
  check ((emoji_id is null and value in ('👍', '👎'))
    or (emoji_id is not null and value = 'custom:' || emoji_id::text))
);

create index entry_reactions_entry on public.entry_reactions(entry_id);
create index entry_reactions_actor on public.entry_reactions(group_id, user_id);
create index entry_reactions_emoji on public.entry_reactions(group_id, emoji_id) where emoji_id is not null;
alter table public.entry_reactions enable row level security;
revoke all on public.entry_reactions from public, anon, authenticated;

create function public.set_entry_reaction(gid uuid, target_entry bigint, reaction text, custom_id uuid, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_group_member(gid) or not exists (
    select 1 from public.entries e
    join public.group_members m on m.group_id = gid and m.user_id = e.user_id
    where e.id = target_entry and e.trashed_at is null
      and e.date <= (now() at time zone 'Asia/Seoul')::date
  ) then
    raise exception 'Entry unavailable' using errcode = '42501';
  end if;

  if enabled then
    insert into public.entry_reactions (group_id, entry_id, user_id, value, emoji_id)
    values (gid, target_entry, auth.uid(), reaction, custom_id)
    on conflict do nothing;
  else
    delete from public.entry_reactions
    where group_id = gid and entry_id = target_entry and user_id = auth.uid() and value = reaction;
  end if;
end;
$$;
revoke all on function public.set_entry_reaction(uuid, bigint, text, uuid, boolean) from public, anon;
grant execute on function public.set_entry_reaction(uuid, bigint, text, uuid, boolean) to authenticated;

create function public.month_entry_reactions(gid uuid, from_day date, to_day date)
returns table(entry_id bigint, value text, count integer, mine boolean)
language sql stable security definer set search_path = '' as $$
  select r.entry_id, r.value, count(*)::integer, bool_or(r.user_id = auth.uid())
  from public.entry_reactions r
  join public.entries e on e.id = r.entry_id
  join public.group_members m on m.group_id = r.group_id and m.user_id = e.user_id
  where r.group_id = gid and public.is_group_member(gid)
    and e.trashed_at is null and e.date between from_day and to_day
    and to_day - from_day between 0 and 30
  group by r.entry_id, r.value;
$$;
revoke all on function public.month_entry_reactions(uuid, date, date) from public, anon;
grant execute on function public.month_entry_reactions(uuid, date, date) to authenticated;
