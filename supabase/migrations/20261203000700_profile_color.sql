-- The existing profile policies allow group members to read and only the owner to update.
alter table public.profiles
  add column profile_color text
  check (profile_color is null or profile_color ~ '^#[0-9a-f]{6}$');
