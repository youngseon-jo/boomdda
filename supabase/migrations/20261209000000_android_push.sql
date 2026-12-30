create table public.android_push_devices (
  token text primary key check (char_length(token) between 20 and 2048),
  user_id uuid not null references auth.users(id) on delete cascade
);
create index android_push_devices_user on public.android_push_devices(user_id);
alter table public.android_push_devices enable row level security;
revoke all on public.android_push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.android_push_devices to service_role;
