-- Turn a plain record (plus the same installment's other monthly records, e.g. migrated from Discord)
-- into a real installment. Replaced records go to the trash so they can be restored.
create function public.convert_entry_to_installment(p_id bigint, p_name text, p_paid_date date, p_total integer,
  p_months integer, p_mode public.installment_mode, p_replace bigint[] default '{}')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_plain_entry(p_id);
  period_from date := date_trunc('month', p_paid_date)::date;
  period_to date := (date_trunc('month', p_paid_date) + make_interval(months => p_months) - interval '1 day')::date;
  rid bigint;
  r public.entries;
  iid bigint;
begin
  if e.canceled_at is not null or e.trashed_at is not null or e.amount <= 0 or e.review_status = 'pending' then
    raise exception 'entry cannot become an installment';
  end if;
  if p_paid_date is null or p_months is null or p_months not between 2 and 24 then raise exception 'invalid installment'; end if;
  if coalesce(array_length(p_replace, 1), 0) > 24 then raise exception 'too many replaced records'; end if;
  foreach rid in array coalesce(p_replace, '{}') loop
    if rid = p_id then continue; end if;
    r := public.lock_my_plain_entry(rid);
    if r.canceled_at is not null or r.trashed_at is not null or r.amount <= 0 or r.review_status = 'pending'
      or r.date not between period_from and period_to then
      raise exception 'replaced record outside the installment';
    end if;
  end loop;
  iid := public.add_installment_classified(p_paid_date, coalesce(nullif(trim(p_name), ''), e.name), p_total, p_months,
    coalesce(p_mode, 'monthly'), e.fixed_kind, e.plea);
  perform public.set_entry_trashed(p_id, true);
  foreach rid in array coalesce(p_replace, '{}') loop
    if rid <> p_id then perform public.set_entry_trashed(rid, true); end if;
  end loop;
  return iid;
end;
$$;
revoke all on function public.convert_entry_to_installment(bigint,text,date,integer,integer,public.installment_mode,bigint[]) from public, anon;
grant execute on function public.convert_entry_to_installment(bigint,text,date,integer,integer,public.installment_mode,bigint[]) to authenticated;
