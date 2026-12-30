-- is_fixed remains the competition exclusion flag. fixed_kind adds the recurring
-- choice category without changing any existing totals.
alter table public.entries add column fixed_kind text check (fixed_kind in ('survival','choice'));
alter table public.installments add column fixed_kind text check (fixed_kind in ('survival','choice'));
alter table public.fixed_costs add column fixed_kind text not null default 'survival' check (fixed_kind in ('survival','choice'));
alter table public.entry_edits add column old_fixed_kind text check (old_fixed_kind in ('survival','choice'));
update public.entries set fixed_kind = 'survival' where is_fixed;
update public.installments set fixed_kind = 'survival' where is_fixed;
update public.entry_edits set old_fixed_kind = 'survival' where old_is_fixed;
grant select (fixed_kind) on public.entries to authenticated;
grant update (fixed_kind) on public.fixed_costs to authenticated;
create policy "fixed_costs: update me" on public.fixed_costs for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Existing clients and RPCs can continue using is_fixed. A choice record has
-- is_fixed=false, so existing ranking and bot calculations remain consistent.
create function public.sync_entry_fixed_kind() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  parent_kind text;
  rule_kind text;
begin
  if new.installment_id is not null then
    select p.fixed_kind into parent_kind from public.installments p where p.id = new.installment_id;
    new.fixed_kind := parent_kind;
  elsif tg_op = 'INSERT' then
    if new.fixed_kind is null and new.is_fixed then
      if new.source = 'push' then
        select f.fixed_kind into rule_kind from public.fixed_costs f where f.user_id = new.user_id and f.name = new.name;
      end if;
      new.fixed_kind := coalesce(rule_kind, 'survival');
    end if;
  elsif new.fixed_kind is not distinct from old.fixed_kind and new.is_fixed is distinct from old.is_fixed then
    new.fixed_kind := case when new.is_fixed then 'survival' end;
  end if;
  new.is_fixed := coalesce(new.fixed_kind = 'survival', false);
  return new;
end;
$$;
create trigger sync_entry_fixed_kind before insert or update on public.entries
for each row execute function public.sync_entry_fixed_kind();

create function public.sync_installment_fixed_kind() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.fixed_kind is null and new.is_fixed then new.fixed_kind := 'survival'; end if;
  elsif new.fixed_kind is not distinct from old.fixed_kind and new.is_fixed is distinct from old.is_fixed then
    new.fixed_kind := case when new.is_fixed then 'survival' end;
  end if;
  new.is_fixed := coalesce(new.fixed_kind = 'survival', false);
  return new;
end;
$$;
create trigger sync_installment_fixed_kind before insert or update on public.installments
for each row execute function public.sync_installment_fixed_kind();

-- Explicit classification changes are atomic and use the existing ownership locks.
-- The current month is the earliest month that can be reclassified.
create function public.set_entry_fixed_kind(p_id bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
  month_start date := date_trunc('month', timezone('Asia/Seoul', now()))::date;
begin
  if p_kind is not null and p_kind not in ('survival', 'choice') then raise exception 'invalid fixed kind'; end if;
  if e.fixed_kind is not distinct from p_kind then return; end if;
  if e.date < month_start then raise exception 'closed month classification'; end if;
  if e.installment_id is not null then
    perform public.lock_my_installment(e.installment_id);
    if exists (select 1 from public.entries where installment_id = e.installment_id and date < month_start) then
      raise exception 'installment includes a closed month';
    end if;
    update public.installments set fixed_kind = p_kind, is_fixed = coalesce(p_kind = 'survival', false) where id = e.installment_id;
    update public.entries set fixed_kind = p_kind, edited_at = now() where installment_id = e.installment_id;
    perform public.recalc_installment(e.installment_id);
  else
    insert into public.entry_edits(entry_id, old_name, old_amount, old_date, old_is_fixed, old_fixed_kind)
    values(e.id, e.name, e.amount, e.date, e.is_fixed, e.fixed_kind);
    update public.entries set fixed_kind = p_kind, is_fixed = coalesce(p_kind = 'survival', false), edited_at = now() where id = p_id;
  end if;
end;
$$;

create function public.add_entry_classified(p_date date, p_name text, p_amount integer, p_kind text, p_plea text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare eid bigint;
begin
  if p_kind is not null and p_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
  eid := public.add_entry(p_date,p_name,p_amount,coalesce(p_kind = 'survival', false),p_plea);
  if p_kind = 'choice' then update public.entries set fixed_kind = p_kind where id = eid; end if;
  return eid;
end;
$$;

create function public.add_installment_classified(p_date date, p_name text, p_total integer, p_months integer,
  p_mode public.installment_mode, p_kind text, p_plea text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare iid bigint;
begin
  if p_kind is not null and p_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
  iid := public.add_installment(p_date,p_name,p_total,p_months,p_mode,coalesce(p_kind = 'survival', false),p_plea);
  if p_kind = 'choice' then
    update public.installments set fixed_kind = p_kind where id = iid;
    perform public.recalc_installment(iid);
  end if;
  return iid;
end;
$$;

create function public.edit_entry_classified(p_id bigint, p_date date, p_name text, p_amount integer, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.entries := public.lock_my_entry(p_id);
begin
  if e.fixed_kind is distinct from p_kind then
    if p_date < date_trunc('month', timezone('Asia/Seoul', now()))::date then raise exception 'closed month classification'; end if;
    perform public.set_entry_fixed_kind(p_id,p_kind);
  end if;
  perform public.edit_entry(p_id,p_date,p_name,p_amount,coalesce(p_kind = 'survival', false));
end;
$$;

create function public.confirm_push_entry_classified(p_id bigint, p_name text, p_kind text, p_date date, p_amount integer, p_plea text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind is not null and p_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
  perform public.confirm_push_entry_details(p_id,p_name,coalesce(p_kind = 'survival', false),p_date,p_amount,p_plea);
  update public.entries set fixed_kind = p_kind, is_fixed = coalesce(p_kind = 'survival', false)
  where id = p_id and user_id = (select auth.uid());
end;
$$;

revoke all on function public.set_entry_fixed_kind(bigint,text),
  public.add_entry_classified(date,text,integer,text,text),
  public.add_installment_classified(date,text,integer,integer,public.installment_mode,text,text),
  public.edit_entry_classified(bigint,date,text,integer,text),
  public.confirm_push_entry_classified(bigint,text,text,date,integer,text) from public, anon;
grant execute on function public.set_entry_fixed_kind(bigint,text),
  public.add_entry_classified(date,text,integer,text,text),
  public.add_installment_classified(date,text,integer,integer,public.installment_mode,text,text),
  public.edit_entry_classified(bigint,date,text,integer,text),
  public.confirm_push_entry_classified(bigint,text,text,date,integer,text) to authenticated;

create or replace function public.import_pasted_entries_with_pleas(p_rows jsonb)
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
    source_ref text, date date, name text, raw text, amount integer, is_fixed boolean, plea text, fixed_kind text
  ) order by source_ref loop
    if item.source_ref is null or item.source_ref !~ '^[a-f0-9]{64}$'
      or item.date is null or item.amount is null or abs(item.amount::bigint) > 999999999
      or item.name is null or char_length(trim(item.name)) not between 1 and 50 then
      raise exception 'invalid import row';
    end if;
    insert into public.paste_import_receipts(user_id, source_ref)
      values (uid, item.source_ref) on conflict do nothing;
    if not found then continue; end if;
    if item.fixed_kind is not null and item.fixed_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
    if item.amount = 0 then
      insert into public.day_closes(user_id, date) values (uid, item.date) on conflict do nothing;
    else
      insert into public.entries(user_id, date, name, raw_merchant, amount, counted_amount, is_fixed, fixed_kind, source, plea)
        values (uid, item.date, trim(item.name), item.raw, item.amount, item.amount, coalesce(item.is_fixed, false), item.fixed_kind, 'paste', nullif(trim(item.plea), ''));
    end if;
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;

create or replace function public.import_photo_entries_with_pleas(p_rows jsonb)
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
    source_ref text, date date, name text, raw text, card text, amount integer, is_fixed boolean, plea text, fixed_kind text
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
    if item.fixed_kind is not null and item.fixed_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
    insert into public.entries(user_id, date, name, raw_merchant, card, amount, counted_amount, is_fixed, fixed_kind, source, plea)
      values (uid, item.date, trim(item.name), nullif(item.raw, ''), nullif(item.card, ''),
        item.amount, item.amount, coalesce(item.is_fixed, false), item.fixed_kind, 'screenshot', nullif(trim(item.plea), ''));
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;

create or replace function public.trash_import_entries_with_pleas(p_rows jsonb, p_source public.entry_source)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  item record;
  saved integer := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_source is null or p_source not in ('paste', 'screenshot')
    or p_rows is null or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'invalid import';
  end if;
  for item in select * from jsonb_to_recordset(p_rows) as r(
    source_ref text, date date, name text, raw text, card text, amount integer, is_fixed boolean, plea text, fixed_kind text
  ) order by source_ref loop
    if item.source_ref is null or item.source_ref !~ '^[a-f0-9]{64}$'
      or item.date is null or item.amount is null or item.amount = 0 or abs(item.amount::bigint) > 999999999
      or item.name is null or char_length(trim(item.name)) not between 1 and 50
      or char_length(item.card) > 50 then
      raise exception 'invalid trash row';
    end if;
    insert into public.paste_import_receipts(user_id, source_ref)
      values (uid, item.source_ref) on conflict do nothing;
    if not found then continue; end if;
    insert into public.entries(user_id, date, name, raw_merchant, card, amount, counted_amount, is_fixed, fixed_kind, source, trashed_at, plea)
      values (uid, item.date, trim(item.name), nullif(item.raw, ''), nullif(item.card, ''),
        item.amount, 0, coalesce(item.is_fixed, false), item.fixed_kind, p_source, now(), nullif(trim(item.plea), ''));
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;

revoke all on function public.import_pasted_entries_with_pleas(jsonb),
  public.import_photo_entries_with_pleas(jsonb), public.trash_import_entries_with_pleas(jsonb, public.entry_source)
  from public, anon;
grant execute on function public.import_pasted_entries_with_pleas(jsonb),
  public.import_photo_entries_with_pleas(jsonb), public.trash_import_entries_with_pleas(jsonb, public.entry_source)
  to authenticated;


create function public.apply_fixed_kind_scope(p_name text, p_kind text, p_from date, p_to date, p_future boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  e record;
  month_start date := date_trunc('month', timezone('Asia/Seoul', now()))::date;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_kind is not null and p_kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
  if p_from is not null then
    for e in select distinct on (coalesce(installment_id, -id)) id from public.entries
      where user_id = uid and name = trim(p_name) and fixed_kind is distinct from p_kind
      and date >= greatest(p_from, month_start) and (p_to is null or date <= p_to)
      and trashed_at is null and canceled_at is null
      and (installment_id is null or not exists (select 1 from public.entries old where old.installment_id = entries.installment_id and old.date < month_start))
      order by coalesce(installment_id, -id), id
    loop
      perform public.set_entry_fixed_kind(e.id, p_kind);
    end loop;
  end if;
  if p_future then
    if p_kind is null then
      delete from public.fixed_costs where user_id = uid and name = trim(p_name);
    else
      insert into public.fixed_costs(user_id,name,fixed_kind) values(uid,trim(p_name),p_kind)
      on conflict(user_id,name) do update set fixed_kind = excluded.fixed_kind;
    end if;
  end if;
end;
$$;
revoke all on function public.apply_fixed_kind_scope(text,text,date,date,boolean) from public, anon;
grant execute on function public.apply_fixed_kind_scope(text,text,date,date,boolean) to authenticated;

create function public.review_fixed_kinds(p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if jsonb_array_length(p_rows) not between 1 and 200 then raise exception 'invalid review size'; end if;
  for item in select * from jsonb_to_recordset(p_rows) as x(name text, kind text)
  loop
    if item.kind is null or item.kind not in ('survival','choice') then raise exception 'invalid fixed kind'; end if;
    perform public.apply_fixed_kind_scope(item.name,item.kind,date_trunc('month', timezone('Asia/Seoul', now()))::date,null,true);
  end loop;
end;
$$;
revoke all on function public.review_fixed_kinds(jsonb) from public, anon;
grant execute on function public.review_fixed_kinds(jsonb) to authenticated;
