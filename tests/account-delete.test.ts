// Integration test against the real Supabase project: account deletion.
// Creates 2 throwaway users; the friend is deleted afterwards. Names and amounts are fake.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { deleteAccount } from "../lib/account";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const run = crypto.randomUUID().slice(0, 8);
type User = { id: string; db: SupabaseClient };
let me: User;
let friend: User;
let shared: { id: string; invite_code: string };
let solo: { id: string };

async function makeUser(tag: string): Promise<User> {
  const email = `ad-${run}-${tag}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: `탈퇴${tag}` } });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { id: data.user.id, db };
}

beforeAll(async () => {
  me = await makeUser("me");
  friend = await makeUser("friend");
  shared = (await me.db.rpc("create_group", { group_name: "같이" })).data;
  solo = (await me.db.rpc("create_group", { group_name: "혼자" })).data;
  expect((await friend.db.rpc("join_group", { code: shared.invite_code })).error).toBeNull();
  expect((await me.db.rpc("add_entry", { p_date: "2026-12-02", p_name: "예시", p_amount: 1000 })).error).toBeNull();
  const png = new Uint8Array([137, 80, 78, 71]);
  expect((await admin.storage.from("avatars").upload(`${me.id}/test.png`, png, { contentType: "image/png" })).error).toBeNull();
});

afterAll(async () => {
  if (friend) await admin.auth.admin.deleteUser(friend.id);
  if (me) await admin.auth.admin.deleteUser(me.id); // only matters if the test failed before deleting
});

it("hands shared groups over, drops solo groups, and removes my data", async () => {
  await deleteAccount(me.db, admin, me.id);

  const kept = (await admin.from("groups").select("id, created_by").eq("id", shared.id).single()).data;
  expect(kept?.created_by).toBe(friend.id);
  expect((await admin.from("group_members").select("user_id").eq("group_id", shared.id)).data).toEqual([{ user_id: friend.id }]);
  expect((await admin.from("groups").select("id").eq("id", solo.id)).data).toEqual([]);
  expect((await admin.from("entries").select("id").eq("user_id", me.id)).data).toEqual([]);
  expect((await admin.storage.from("avatars").list(me.id)).data).toEqual([]);
  expect((await admin.auth.admin.getUserById(me.id)).data.user).toBeNull();
});
