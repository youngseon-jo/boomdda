-- Review of fixed-kind names: month (selected month only) | all (every month, plus the future name rule).
-- Without p_scope the old behavior stays: a past month stays in that month, the current month also covers the future.
drop function public.review_fixed_kinds_for_month(jsonb,date);
create function public.review_fixed_kinds_for_month(p_rows jsonb, p_month date, p_scope text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare item record;
  month_start date := date_trunc('month',p_month)::date;
  month_end date := (date_trunc('month',p_month) + interval '1 month - 1 day')::date;
  current_start date := date_trunc('month',timezone('Asia/Seoul',now()))::date;
begin
  if auth.uid() is null or p_month is null or month_start > current_start then raise exception 'invalid review month'; end if;
  if p_scope is not null and p_scope not in ('month','all') then raise exception 'invalid review scope'; end if;
  if jsonb_array_length(p_rows) not between 1 and 200 then raise exception 'invalid review size'; end if;
  for item in select * from jsonb_to_recordset(p_rows) as x(name text, kind text) loop
    if item.kind is null or item.kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
    if p_scope = 'all' then
      perform public.apply_fixed_kind_scope(item.name,item.kind,'-infinity'::date,null,true);
    elsif p_scope = 'month' then
      perform public.apply_fixed_kind_scope(item.name,item.kind,month_start,month_end,false);
    else
      perform public.apply_fixed_kind_scope(item.name,item.kind,month_start,
        case when month_start < current_start then month_end end, month_start = current_start);
    end if;
  end loop;
end;
$$;
revoke all on function public.review_fixed_kinds_for_month(jsonb,date,text) from public, anon;
grant execute on function public.review_fixed_kinds_for_month(jsonb,date,text) to authenticated;
