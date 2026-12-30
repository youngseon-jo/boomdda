-- Last seen monthly variable total per group member, so a write can tell who just overtook whom.
-- Separate from rank_snapshots, which holds the 09:00 daily ranks. Only the server (service role) uses it.
create table public.live_ranks (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null,
  total bigint not null,
  primary key (group_id, user_id)
);
alter table public.live_ranks enable row level security;
revoke all on public.live_ranks from public, anon, authenticated;
grant select, insert, update, delete on public.live_ranks to service_role;

-- A reaction is pushed once per (recipient, reactor, target, emoji), however often it is toggled.
-- target: entry id, or "day:YYYY-MM-DD" for a 빵원 card.
create table public.reaction_pushes (
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  target text not null check (char_length(target) <= 40),
  value text not null check (char_length(value) <= 60),
  created_at timestamptz not null default now(),
  primary key (user_id, actor_id, target, value)
);
alter table public.reaction_pushes enable row level security;
revoke all on public.reaction_pushes from public, anon, authenticated;
grant select, insert, delete on public.reaction_pushes to service_role;
