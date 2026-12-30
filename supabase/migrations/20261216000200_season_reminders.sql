create unique index notifications_season_reminder_once_per_day
  on public.notifications (group_id, user_id, day, value)
  where kind = 'close' and value like 'season-reminder:%';
