alter type public.entry_source add value if not exists 'paste';

create table public.paste_import_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_ref text not null,
  primary key (user_id, source_ref)
);
alter table public.paste_import_receipts enable row level security;

create function public.import_pasted_entries(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  item record;
  saved integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'invalid import size';
  end if;
  for item in select * from jsonb_to_recordset(p_rows) as r(
    source_ref text, date date, name text, raw text, amount integer, is_fixed boolean
  ) order by source_ref loop
    if item.source_ref is null or item.source_ref !~ '^[a-f0-9]{64}$'
      or item.date is null or item.amount is null or abs(item.amount::bigint) > 999999999
      or item.name is null or char_length(trim(item.name)) not between 1 and 50 then
      raise exception 'invalid import row';
    end if;
    insert into public.paste_import_receipts(user_id, source_ref)
      values (uid, item.source_ref) on conflict do nothing;
    if not found then continue; end if;
    if item.amount = 0 then
      insert into public.day_closes(user_id, date) values (uid, item.date) on conflict do nothing;
    else
      insert into public.entries(user_id, date, name, raw_merchant, amount, counted_amount, is_fixed, source)
        values (uid, item.date, trim(item.name), item.raw, item.amount, item.amount, coalesce(item.is_fixed, false), 'paste');
    end if;
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;
revoke all on function public.import_pasted_entries(jsonb) from public, anon;
grant execute on function public.import_pasted_entries(jsonb) to authenticated;
