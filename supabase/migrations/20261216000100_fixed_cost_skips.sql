-- "이번 달 건너뛰기" for a fixed cost the inbox suggests from last month (e.g. a canceled subscription).
create table public.fixed_cost_skips (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 50),
  month date not null check (extract(day from month) = 1),
  primary key (user_id, name, month)
);
alter table public.fixed_cost_skips enable row level security;
create policy "owner reads own skips" on public.fixed_cost_skips for select to authenticated
  using (user_id = (select auth.uid()));
create policy "owner adds own skips" on public.fixed_cost_skips for insert to authenticated
  with check (user_id = (select auth.uid()));
grant select, insert on public.fixed_cost_skips to authenticated;
