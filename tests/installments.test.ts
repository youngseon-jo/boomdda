// Integration test against the real Supabase project: 할부 RPCs, locks, totals.
// Creates 2 throwaway users (A owns installments, B shares A's group) and deletes them afterwards.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMonths, monthRange, todayKst } from "@/lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const run = crypto.randomUUID().slice(0, 8);
type User = { id: string; db: SupabaseClient };
let a: User;
let b: User;
let gid: string;

async function makeUser(tag: string): Promise<User> {
  const email = `inst-${run}-${tag}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: `할부${tag}` } });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { id: data.user.id, db };
}

const today = todayKst();
const rows = async (iid: number) => {
  const { data, error } = await a.db.from("entries")
    .select("date, name, amount, counted_amount, is_fixed, canceled_at, trashed_at, installment_no")
    .eq("installment_id", iid).order("installment_no");
  if (error) throw error;
  return data!;
};
const add = async (total: number, months: number, mode: "monthly" | "lump", date = today) => {
  const { data, error } = await a.db.rpc("add_installment", { p_date: date, p_name: "노트북", p_total: total, p_months: months, p_mode: mode });
  if (error) throw error;
  return data as number;
};
const myTotal = async (date: string) => {
  const { from, to } = monthRange(date);
  const { data } = await b.db.rpc("group_month_totals", { gid, from_date: from, to_date: to });
  return Number(data?.find((r: { user_id: string }) => r.user_id === a.id)?.total);
};

beforeAll(async () => {
  a = await makeUser("a");
  b = await makeUser("b");
  const { data: g, error } = await a.db.rpc("create_group", { group_name: "할부테스트" });
  if (error) throw error;
  gid = g.id;
  const { error: je } = await b.db.rpc("join_group", { code: g.invite_code });
  if (je) throw je;
});

afterAll(async () => {
  for (const u of [a, b]) if (u) await admin.auth.admin.deleteUser(u.id);
});

describe("add_installment", () => {
  it("creates every 회차 at once: paid date, then the 1st of following months; remainder first", async () => {
    const iid = await add(100_000, 3, "monthly");
    const r = await rows(iid);
    expect(r.map((x) => x.date)).toEqual([today, addMonths(`${today.slice(0, 8)}01`, 1), addMonths(`${today.slice(0, 8)}01`, 2)]);
    expect(r.map((x) => x.amount)).toEqual([33_334, 33_333, 33_333]);
    expect(r.map((x) => x.counted_amount)).toEqual([33_334, 33_333, 33_333]);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("lump: whole total counted on the 1st 회차, later rows 0", async () => {
    const iid = await add(90_000, 3, "lump");
    expect((await rows(iid)).map((x) => x.counted_amount)).toEqual([90_000, 0, 0]);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("future 회차 are not in this month's or a later month's total until their date", async () => {
    const before = await myTotal(today);
    const iid = await add(60_000, 2, "monthly");
    expect(await myTotal(today)).toBe(before + 30_000);
    expect(await myTotal(addMonths(today, 1))).toBe(0); // next month's 1st hasn't arrived
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
    expect(await myTotal(today)).toBe(before);
  });
});

describe("installment state changes (parent decides, all 회차 together)", () => {
  it("cancel = whole cancel; undo restores", async () => {
    const iid = await add(60_000, 3, "monthly");
    await a.db.rpc("set_installment_canceled", { p_id: iid, p_canceled: true });
    let r = await rows(iid);
    expect(r.every((x) => x.canceled_at && x.counted_amount === 0)).toBe(true);
    expect((await a.db.rpc("set_installment_mode", { p_id: iid, p_mode: "lump" })).error).not.toBeNull();
    await a.db.rpc("set_installment_canceled", { p_id: iid, p_canceled: false });
    r = await rows(iid);
    expect(r.map((x) => x.counted_amount)).toEqual([20_000, 20_000, 20_000]);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("partial cancel re-splits every 회차; revert restores; can't cancel below 1원 per 회차", async () => {
    const iid = await add(60_000, 3, "monthly");
    expect((await a.db.rpc("installment_partial_cancel", { p_id: iid, p_amount: 10_000 })).error).toBeNull();
    expect((await rows(iid)).map((x) => x.amount)).toEqual([16_668, 16_666, 16_666]);
    expect((await a.db.rpc("installment_partial_cancel", { p_id: iid, p_amount: 49_998 })).error).not.toBeNull();
    await a.db.rpc("revert_installment_partial_cancel", { p_id: iid });
    expect((await rows(iid)).map((x) => x.amount)).toEqual([20_000, 20_000, 20_000]);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("mode change in the paid month; fixed flag goes to every 회차", async () => {
    const iid = await add(60_000, 3, "monthly");
    expect((await a.db.rpc("set_installment_mode", { p_id: iid, p_mode: "lump" })).error).toBeNull();
    expect((await rows(iid)).map((x) => x.counted_amount)).toEqual([60_000, 0, 0]);
    await a.db.rpc("set_installment_fixed", { p_id: iid, p_fixed: true });
    expect((await rows(iid)).every((x) => x.is_fixed)).toBe(true);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("mode change is refused once the paid month is over", async () => {
    const iid = await add(60_000, 3, "monthly", addMonths(today, -1));
    expect((await a.db.rpc("set_installment_mode", { p_id: iid, p_mode: "lump" })).error).not.toBeNull();
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("trash and restore move every 회차 together", async () => {
    const iid = await add(30_000, 3, "monthly");
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
    expect((await rows(iid)).every((x) => x.trashed_at && x.counted_amount === 0)).toBe(true);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: false });
    expect((await rows(iid)).map((x) => x.counted_amount)).toEqual([10_000, 10_000, 10_000]);
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });
});

describe("locks and permissions", () => {
  it("per-entry functions refuse 회차 rows; name edit renames the whole installment", async () => {
    const iid = await add(30_000, 3, "monthly");
    const { data: first } = await a.db.from("entries").select("id, date, amount, is_fixed").eq("installment_id", iid).eq("installment_no", 1).single();
    const id = first!.id;
    expect((await a.db.rpc("set_entry_trashed", { p_id: id, p_trashed: true })).error).not.toBeNull();
    expect((await a.db.rpc("set_entry_canceled", { p_id: id, p_canceled: true })).error).not.toBeNull();
    expect((await a.db.rpc("partial_cancel", { p_id: id, p_amount: 100 })).error).not.toBeNull();
    expect((await a.db.rpc("edit_entry", { p_id: id, p_date: first!.date, p_name: "노트북", p_amount: 1, p_is_fixed: false })).error).not.toBeNull();
    expect((await a.db.rpc("edit_entry", { p_id: id, p_date: first!.date, p_name: "맥북", p_amount: first!.amount, p_is_fixed: first!.is_fixed })).error).toBeNull();
    expect((await rows(iid)).every((x) => x.name === "맥북")).toBe(true);
    expect((await a.db.rpc("set_plea", { p_id: id, p_plea: "일할 때 씀" })).error).toBeNull();
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });

  it("group mates can read but not change someone else's installment", async () => {
    const iid = await add(30_000, 3, "monthly");
    const { data } = await b.db.from("installments").select("id, mode").eq("id", iid).single();
    expect(data?.mode).toBe("monthly");
    expect((await b.db.rpc("set_installment_canceled", { p_id: iid, p_canceled: true })).error).not.toBeNull();
    expect((await b.db.from("installments").update({ total: 1 }).eq("id", iid)).error).not.toBeNull();
    await a.db.rpc("set_installment_trashed", { p_id: iid, p_trashed: true });
  });
});
