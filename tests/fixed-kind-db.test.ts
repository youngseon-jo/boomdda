import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { todayKst, addMonths } from "../lib/ledger";
import { loadDueFixed } from "../lib/fixed-due";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const db: SupabaseClient = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
let uid: string;
let gid: string;
const today = todayKst();
const previous = addMonths(today.slice(0, 7) + "-01", -1);

beforeAll(async () => {
  const email = `fixed-kind-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  uid = data.user.id;
  const login = await db.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  const group = await db.rpc("create_group", { group_name: "분류 테스트" });
  if (group.error) throw group.error;
  gid = group.data.id;
});
afterAll(async () => {
  if (uid) await admin.auth.admin.deleteUser(uid);
});

async function add(name: string, amount: number, kind: string | null, date = today) {
  const { data, error } = await db.rpc("add_entry_classified", { p_date: date, p_name: name, p_amount: amount, p_kind: kind });
  if (error) throw error;
  return data as number;
}
async function total(date: string) {
  const { data, error } = await db.rpc("group_month_totals", { gid, from_date: date.slice(0, 7) + "-01", to_date: date });
  if (error) throw error;
  return Number(data.find((row: { user_id: string }) => row.user_id === uid).total);
}

it("counts choice and normal spending, excludes survival, and permits explicit prior-month changes", async () => {
  const old = await add("예시 월세", 500, "survival", previous);
  await add("예시 구독", 100, "choice", previous);
  const survival = await add("예시 월세", 500, "survival");
  const choice = await add("예시 구독", 100, "choice");
  await add("예시 식사", 50, null);
  expect(await total(today)).toBe(150);
  expect(await total(previous)).toBe(100);
  const change = await db.rpc("set_entry_fixed_kind", { p_id: survival, p_kind: "choice" });
  expect(change.error).toBeNull();
  expect(await total(today)).toBe(650);
  expect((await db.rpc("set_entry_fixed_kind", { p_id: old, p_kind: "choice" })).error).toBeNull();
  expect(await total(previous)).toBe(600);
  const clear = await db.rpc("set_entry_fixed_kind", { p_id: choice, p_kind: null });
  expect(clear.error).toBeNull();
  expect(await total(today)).toBe(650);
  const record = await db.from("entries").select("fixed_kind,is_fixed").eq("id", choice).single();
  expect(record.data).toEqual({ fixed_kind: null, is_fixed: false });
});

it("preserves both recurring categories and applies name rules to future records", async () => {
  await add("예시 반복 구독", 200, "choice", previous);
  await add("예시 보험", 300, "survival", previous);
  const due = (await loadDueFixed(db, uid)).get(uid) ?? [];
  expect(due.find(row => row.name === "예시 반복 구독")?.fixed_kind).toBe("choice");
  expect(due.find(row => row.name === "예시 보험")?.fixed_kind).toBe("survival");
  const review = await db.rpc("review_fixed_kinds", { p_rows: [{ name: "예시 보험", kind: "choice" }] });
  expect(review.error).toBeNull();
  const rule = await db.from("fixed_costs").select("fixed_kind").eq("name", "예시 보험").single();
  expect(rule.data?.fixed_kind).toBe("choice");
  expect((await loadDueFixed(db, uid)).get(uid)?.find(row => row.name === "예시 보험")?.fixed_kind).toBe("choice");
});

it("keeps installment installments and imports classified consistently", async () => {
  const installment = await db.rpc("add_installment_classified", {
    p_date: today, p_name: "예시 기기", p_total: 300, p_months: 3, p_mode: "monthly", p_kind: "choice",
  });
  expect(installment.error).toBeNull();
  const rows = await db.from("entries").select("id,fixed_kind,is_fixed").eq("installment_id", installment.data);
  expect(rows.data).toHaveLength(3);
  expect(rows.data?.every(row => row.fixed_kind === "choice" && row.is_fixed === false)).toBe(true);
  expect((await db.rpc("set_entry_fixed_kind", { p_id: rows.data![0].id, p_kind: "survival" })).error).toBeNull();
  const updated = await db.from("entries").select("fixed_kind,is_fixed").eq("installment_id", installment.data);
  expect(updated.data?.every(row => row.fixed_kind === "survival" && row.is_fixed === true)).toBe(true);
  const source = "a".repeat(64);
  const importRows = [{ source_ref: source, date: today, name: "예시 멤버십", raw: "예시 멤버십", amount: 250, fixed_kind: "choice", is_fixed: false, plea: "" }];
  const imported = await db.rpc("import_pasted_entries_with_pleas", { p_rows: importRows });
  expect(imported.error).toBeNull();
  expect(imported.data).toBe(1);
  const retry = await db.rpc("import_pasted_entries_with_pleas", { p_rows: importRows });
  expect(retry.data).toBe(0);
  const result = await db.from("entries").select("fixed_kind,is_fixed").eq("name", "예시 멤버십").single();
  expect(result.data).toEqual({ fixed_kind: "choice", is_fixed: false });
});

it("reviews a past month alone or from that month onward", async () => {
  const past = await add("예시 범위", 100, "survival", previous);
  const now = await add("예시 범위", 100, "survival");
  const kinds = async () => (await db.from("entries").select("id,fixed_kind").in("id", [past, now])).data
    ?.sort((a, b) => a.id - b.id).map(row => row.fixed_kind);
  expect((await db.rpc("review_fixed_kinds_for_month", { p_rows: [{ name: "예시 범위", kind: "choice" }], p_month: previous, p_scope: "month" })).error).toBeNull();
  expect(await kinds()).toEqual(["choice", "survival"]);
  expect((await db.rpc("review_fixed_kinds_for_month", { p_rows: [{ name: "예시 범위", kind: "choice" }], p_month: previous, p_scope: "all" })).error).toBeNull();
  expect(await kinds()).toEqual(["choice", "choice"]);
  expect((await db.from("fixed_costs").select("fixed_kind").eq("name", "예시 범위").single()).data?.fixed_kind).toBe("choice");
  expect((await db.rpc("review_fixed_kinds_for_month", { p_rows: [{ name: "예시 범위", kind: "choice" }], p_month: previous, p_scope: "bad" })).error).not.toBeNull();
});

it("reviews every month, older and later, for the same name", async () => {
  const older = await add("예시 과거범위", 100, "survival", addMonths(previous, -1));
  const past = await add("예시 과거범위", 100, "survival", previous);
  const now = await add("예시 과거범위", 100, "survival");
  expect((await db.rpc("review_fixed_kinds_for_month", { p_rows: [{ name: "예시 과거범위", kind: "choice" }], p_month: previous, p_scope: "all" })).error).toBeNull();
  const rows = (await db.from("entries").select("id,fixed_kind").in("id", [older, past, now])).data?.sort((a, b) => a.id - b.id).map(row => row.fixed_kind);
  expect(rows).toEqual(["choice", "choice", "choice"]);
});

it("accepts -infinity as the start of the all-months scope", async () => {
  const older = await add("예시 전체범위", 100, null, previous);
  const now = await add("예시 전체범위", 100, null);
  expect((await db.rpc("apply_fixed_kind_scope", { p_name: "예시 전체범위", p_kind: "choice", p_from: "-infinity", p_to: null, p_future: true })).error).toBeNull();
  const rows = (await db.from("entries").select("fixed_kind").in("id", [older, now])).data?.map(row => row.fixed_kind);
  expect(rows).toEqual(["choice", "choice"]);
});
