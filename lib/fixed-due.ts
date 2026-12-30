import type { FixedKind } from "@/lib/fixed-kind";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dueFixedCosts, monthRange, todayKst, ymd } from "@/lib/ledger";

/**
 * Fixed costs due this month but not registered or skipped yet, per user.
 * Pass `userId` for one user (user client, RLS); omit it for every user (admin client, cron).
 */
export async function loadDueFixed(supabase: SupabaseClient, userId?: string, today = todayKst()) {
  const [year, month] = today.split("-").map(Number);
  const [lastYear, lastMonth] = month === 1 ? [year - 1, 12] : [year, month - 1];
  const monthStart = ymd(year, month, 1);
  let last = supabase.from("entries").select("user_id,date,name,amount,fixed_kind").not("fixed_kind", "is", null)
    .is("trashed_at", null).is("canceled_at", null).is("installment_id", null)
    .gte("date", ymd(lastYear, lastMonth, 1)).lt("date", monthStart);
  let current = supabase.from("entries").select("user_id,name").is("trashed_at", null).is("canceled_at", null).gte("date", monthStart).lte("date", monthRange(today).to);
  let rules = supabase.from("fixed_costs").select("user_id,name,fixed_kind");
  let skipped = supabase.from("fixed_cost_skips").select("user_id,name").eq("month", monthStart);
  if (userId) {
    last = last.eq("user_id", userId);
    current = current.eq("user_id", userId);
    skipped = skipped.eq("user_id", userId);
    rules = rules.eq("user_id", userId);
  }
  const [lastRows, currentRows, skips, ruleRows] = await Promise.all([last, current, skipped, rules]);
  if (lastRows.error || currentRows.error || skips.error || ruleRows.error) throw new Error("고정비를 불러오지 못했어요.");
  const done = new Map<string, Set<string>>();
  for (const row of [...currentRows.data, ...skips.data]) done.set(row.user_id, (done.get(row.user_id) ?? new Set()).add(row.name));
  const byUser = new Map<string, typeof lastRows.data>();
  for (const row of lastRows.data) byUser.set(row.user_id, [...byUser.get(row.user_id) ?? [], row]);
  const ruleByName = new Map(ruleRows.data.map(row => [row.user_id + ":" + row.name, row.fixed_kind as FixedKind]));
  const due = new Map<string, { date: string; name: string; amount: number; fixed_kind: FixedKind }[]>();
  for (const [user, rows] of byUser) {
    const list = dueFixedCosts(rows, done.get(user) ?? new Set(), today);
    if (list.length) due.set(user, list.map(item => ({ ...item, fixed_kind: ruleByName.get(user + ":" + item.name) ?? item.fixed_kind })));
  }
  return due;
}
