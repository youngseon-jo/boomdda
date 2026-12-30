create function public.import_photo_entries(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  item record;
  saved integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_rows is null or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'invalid import size';
  end if;
  for item in select * from jsonb_to_recordset(p_rows) as r(
    source_ref text, date date, name text, raw text, card text, amount integer, is_fixed boolean
  ) order by source_ref loop
    if item.source_ref is null or item.source_ref !~ '^[a-f0-9]{64}$'
      or item.date is null or item.amount is null or item.amount = 0 or abs(item.amount::bigint) > 999999999
      or item.name is null or char_length(trim(item.name)) not between 1 and 50
      or length(item.raw) > 100 or length(item.card) > 50 then
      raise exception 'invalid import row';
    end if;
    insert into public.paste_import_receipts(user_id, source_ref)
      values (uid, item.source_ref) on conflict do nothing;
    if not found then continue; end if;
    insert into public.entries(user_id, date, name, raw_merchant, card, amount, counted_amount, is_fixed, source)
      values (uid, item.date, trim(item.name), nullif(item.raw, ''), nullif(item.card, ''),
        item.amount, item.amount, coalesce(item.is_fixed, false), 'screenshot');
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;
revoke all on function public.import_photo_entries(jsonb) from public, anon;
grant execute on function public.import_photo_entries(jsonb) to authenticated;
