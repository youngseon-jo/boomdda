import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addMonths, todayKst } from "../lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const users: string[] = [];
async function login() {
  const email = `convert-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  users.push(created.data.user.id);
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const signed = await db.auth.signInWithPassword({ email, password });
  if (signed.error) throw signed.error;
  return db;
}
let db: SupabaseClient;
let other: SupabaseClient;
beforeAll(async () => { [db, other] = await Promise.all([login(), login()]); });
afterAll(async () => { for (const id of users) await admin.auth.admin.deleteUser(id); });

const start = addMonths(todayKst().slice(0, 7) + "-01", -2);
const day = (monthOffset: number) => addMonths(start, monthOffset).slice(0, 8) + "05";
async function add(client: SupabaseClient, name: string, amount: number, date: string) {
  const { data, error } = await client.rpc("add_entry_classified", { p_date: date, p_name: name, p_amount: amount, p_kind: "choice" });
  if (error) throw error;
  return data as number;
}

it("turns monthly records into one installment and trashes the replaced ones", async () => {
  const first = await add(db, "예시 노트북 할부 1/3", 1000, day(0));
  const second = await add(db, "예시노트북 2/3", 1000, day(1));
  const keep = await add(db, "예시 커피", 1000, day(1));
  const { data: iid, error } = await db.rpc("convert_entry_to_installment", {
    p_id: first, p_name: "예시 노트북", p_paid_date: day(0), p_total: 3000, p_months: 3, p_mode: "monthly", p_replace: [second],
  });
  expect(error).toBeNull();
  const rounds = await db.from("entries").select("name,amount,fixed_kind,installment_no").eq("installment_id", iid).order("installment_no");
  expect(rounds.data).toEqual([1, 2, 3].map(no => ({ name: "예시 노트북", amount: 1000, fixed_kind: "choice", installment_no: no })));
  const old = await db.from("entries").select("id,trashed_at").in("id", [first, second, keep]).order("id");
  expect(old.data?.map(row => row.trashed_at !== null)).toEqual([true, true, false]);
});

it("rejects records outside the period or owned by someone else, and changes nothing", async () => {
  const source = await add(db, "예시 태블릿 1/2", 500, day(0));
  const outside = await add(db, "예시 태블릿 2/2", 500, day(2));
  const foreign = await add(other, "예시 태블릿", 500, day(1));
  for (const replace of [[outside], [foreign]]) {
    const { error } = await db.rpc("convert_entry_to_installment", {
      p_id: source, p_name: "예시 태블릿", p_paid_date: day(0), p_total: 1000, p_months: 2, p_mode: "monthly", p_replace: replace,
    });
    expect(error).not.toBeNull();
  }
  const row = await db.from("entries").select("trashed_at").eq("id", source).single();
  expect(row.data?.trashed_at).toBeNull();
  const made = await db.from("installments").select("id").eq("name", "예시 태블릿");
  expect(made.data).toHaveLength(0);
});
