-- Rename existing metadata without altering storage paths or reactions.
begin;
lock table public.group_emojis in share row exclusive mode;
drop index public.group_emoji_name;
with numbered as (
  select id, row_number() over (partition by group_id order by id) as number
  from public.group_emojis
)
update public.group_emojis as emoji
set name = '이모티콘 ' || numbered.number
from numbered
where emoji.id = numbered.id;
create unique index group_emoji_name on public.group_emojis(group_id, lower(name));
commit;
