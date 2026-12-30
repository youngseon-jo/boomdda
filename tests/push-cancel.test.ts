// Integration test against the real Supabase project: card alert resends and cancel alerts.
// Creates 1 throwaway user and deletes it afterwards. Amounts and merchants are fake.
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const run = crypto.randomUUID().slice(0, 8);
let me: { id: string; db: SupabaseClient };
let token: string;
const day = "2025-05-10";
const hash = (s: string) => createHash("sha256").update(`${run}:${s}`).digest("hex");
const push = (text: string, at: string, amount: number, merchant: string, cancel = false) => admin.rpc("receive_card_push", {
  p_token: token, p_package: "test.card.app", p_posted_at: `${day}T${at}+09:00`, p_text: text, p_hash: hash(text),
  p_date: day, p_merchant: merchant, p_amount: amount, p_cancel: cancel,
});
const openCancels = async () => (await me.db.from("push_events").select("id,target_entry_id")
  .eq("kind", "cancel").is("resolved_at", null).order("id")).data ?? [];
const entry = async (merchant: string) => (await admin.from("entries")
  .select("id,review_status,counted_amount,canceled_at,trashed_at").eq("user_id", me.id).eq("raw_merchant", merchant).single()).data!;

beforeAll(async () => {
  const email = `pc-${run}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: "취소" } });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  me = { id: data.user.id, db };
  token = (await db.from("webhook_tokens").select("token").single()).data!.token;
});

afterAll(async () => {
  if (me) await admin.auth.admin.deleteUser(me.id);
});

it("treats the same alert re-posted within 10 seconds as a resend", async () => {
  expect((await push("A 승인 1,000원", "09:00:00.000", 1000, "가게A")).data).toBe("pending");
  expect((await push("A 승인 1,000원", "09:00:00.007", 1000, "가게A")).data).toBe("duplicate");
  expect((await push("A 승인 1,000원", "09:03:00", 1000, "가게A")).data).toBe("possible_duplicate");
});

it("links a cancel alert to the pending purchase and trashes it on apply", async () => {
  await push("B 승인 2,000원", "10:00:00", 2000, "가게B");
  expect((await push("B 취소 2,000원", "10:05:00", 2000, "가게B", true)).data).toBe("cancel_pending");
  const [alert] = await openCancels();
  const purchase = await entry("가게B");
  expect(alert.target_entry_id).toBe(purchase.id);
  expect((await me.db.rpc("apply_push_cancel", { p_event: alert.id })).error).toBeNull();
  expect((await entry("가게B")).trashed_at).not.toBeNull();
  expect(await openCancels()).toEqual([]);
  expect((await me.db.rpc("apply_push_cancel", { p_event: alert.id })).error).not.toBeNull();
});

it("cancels a registered purchase in full or in part", async () => {
  await push("C 승인 5,000원", "11:00:00", 5000, "가게C");
  const c = await entry("가게C");
  expect((await me.db.rpc("confirm_push_entry", { p_id: c.id, p_name: "가게C", p_fixed: false })).error).toBeNull();
  await push("C 취소 1,500원", "11:10:00", 1500, "가게C", true);
  const [partial] = await openCancels();
  expect((await me.db.rpc("apply_push_cancel", { p_event: partial.id })).error).toBeNull();
  expect((await entry("가게C")).counted_amount).toBe(3500);
  await push("C 취소 3,500원", "11:20:00", 3500, "가게C", true);
  const [rest] = await openCancels();
  expect((await me.db.rpc("apply_push_cancel", { p_event: rest.id })).error).toBeNull();
  expect((await entry("가게C")).canceled_at).not.toBeNull();
});

it("keeps an unmatched cancel alert until dismissed", async () => {
  await push("D 취소 9,000원", "12:00:00", 9000, "없는가게", true);
  const [alert] = await openCancels();
  expect(alert.target_entry_id).toBeNull();
  expect((await me.db.rpc("apply_push_cancel", { p_event: alert.id })).error).not.toBeNull();
  expect((await me.db.rpc("dismiss_push_cancel", { p_event: alert.id })).error).toBeNull();
  expect(await openCancels()).toEqual([]);
  expect((await admin.rpc("dismiss_push_cancel", { p_event: alert.id })).error).not.toBeNull();
});
