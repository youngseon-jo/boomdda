create function public.confirm_push_entry_details(
  p_id bigint, p_name text, p_fixed boolean, p_date date, p_amount integer, p_plea text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.entries
    where id = p_id and user_id = (select auth.uid()) and source = 'push'
      and review_status = 'pending' and trashed_at is null
    for update;
  if not found then raise exception 'entry not pending'; end if;
  if p_date is null or p_amount is null or p_amount <= 0 or p_amount > 999999999
    or p_name is null or char_length(trim(p_name)) not between 1 and 50
    or char_length(trim(p_plea)) > 160 then
    raise exception 'invalid entry details';
  end if;
  perform public.edit_entry(p_id, p_date, p_name, p_amount, coalesce(p_fixed, false));
  perform public.set_plea(p_id, p_plea);
  perform public.confirm_push_entry(p_id, p_name, p_fixed);
end;
$$;
revoke all on function public.confirm_push_entry_details(bigint, text, boolean, date, integer, text) from public, anon;
grant execute on function public.confirm_push_entry_details(bigint, text, boolean, date, integer, text) to authenticated;
