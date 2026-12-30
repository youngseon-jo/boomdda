-- Web push notifications: device subscriptions, last-sent rank per group member, cron totals.

create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
create policy "owner reads own subscriptions" on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "owner deletes own subscriptions" on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Save (or move to me) this device's subscription. One endpoint = one device.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ((select auth.uid()), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- Rank last told to each member (compared at the next morning run).
create table public.rank_snapshots (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null,
  rank integer not null check (rank >= 1),
  primary key (group_id, user_id)
);
alter table public.rank_snapshots enable row level security;
revoke all on public.rank_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.rank_snapshots to service_role;

-- Month variable-spend totals for every group member (cron only; no membership check).
create function public.cron_group_totals(from_date date, to_date date)
returns table (group_id uuid, group_name text, user_id uuid, total bigint)
language sql stable security definer set search_path = '' as $$
  select m.group_id, g.name, m.user_id,
    coalesce(sum(e.counted_amount) filter (where not e.is_fixed), 0)
  from public.group_members m
  join public.groups g on g.id = m.group_id
  left join public.entries e on e.user_id = m.user_id and e.date between from_date and to_date
  group by m.group_id, g.name, m.user_id;
$$;
revoke all on function public.cron_group_totals(date, date) from public, anon, authenticated;
grant execute on function public.cron_group_totals(date, date) to service_role;
