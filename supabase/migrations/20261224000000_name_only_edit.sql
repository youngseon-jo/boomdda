-- Name-only edits stay in entry_edits but no longer show (수정됨): only amount/date/fixed affect the ranking.
create or replace function public.edit_entry(
  p_id bigint, p_date date, p_name text, p_amount integer, p_is_fixed boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.entries := public.lock_my_entry(p_id);
  canceled_sum integer;
begin
  if e.installment_id is not null then
    if e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then
      raise exception 'installment rows change only through installment functions';
    end if;
    perform public.lock_my_installment(e.installment_id);
    update public.installments set name = trim(p_name) where id = e.installment_id;
    insert into public.entry_edits (entry_id, old_name, old_amount, old_date, old_is_fixed, old_fixed_kind)
    select id, name, amount, date, is_fixed, fixed_kind from public.entries
    where installment_id = e.installment_id and name is distinct from trim(p_name);
    update public.entries set name = trim(p_name)
    where installment_id = e.installment_id and name is distinct from trim(p_name);
    return;
  end if;
  select coalesce(sum(amount), 0) into canceled_sum
  from public.entry_cancellations where entry_id = p_id and reverted_at is null;
  if p_amount = 0 or (canceled_sum > 0 and p_amount < canceled_sum) then
    raise exception 'amount below partial cancellations';
  end if;
  if e.name is distinct from trim(p_name) or e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then
    insert into public.entry_edits (entry_id, old_name, old_amount, old_date, old_is_fixed, old_fixed_kind)
    values (e.id, e.name, e.amount, e.date, e.is_fixed, e.fixed_kind);
    update public.entries
    set name = trim(p_name), amount = p_amount, date = p_date, is_fixed = p_is_fixed,
      edited_at = case when e.amount <> p_amount or e.date <> p_date or e.is_fixed <> p_is_fixed then now() else edited_at end
    where id = p_id;
    perform public.recalc_entry(p_id);
  end if;
end;
$$;

-- Backfill: edited_at = last logged edit that changed more than the name (null if none).
-- Only rows whose current edited_at came from a logged edit; installment rows have no name history to check.
with s as (
  select x.entry_id, x.edited_at,
    not (x.old_name is distinct from coalesce(lead(x.old_name) over w, e.name)
     and x.old_amount = coalesce(lead(x.old_amount) over w, e.amount)
     and x.old_date = coalesce(lead(x.old_date) over w, e.date)
     and x.old_is_fixed = coalesce(lead(x.old_is_fixed) over w, e.is_fixed)) counts
  from public.entry_edits x join public.entries e on e.id = x.entry_id
  window w as (partition by x.entry_id order by x.edited_at, x.id)
), fix as (
  select e.id, (select max(s.edited_at) from s where s.entry_id = e.id and s.counts) new_edited_at
  from public.entries e
  where e.installment_id is null and e.edited_at is not null
    and exists (select 1 from s where s.entry_id = e.id and s.edited_at = e.edited_at)
)
update public.entries e set edited_at = fix.new_edited_at
from fix where fix.id = e.id and e.edited_at is distinct from fix.new_edited_at;
