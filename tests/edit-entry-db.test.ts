import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { todayKst } from "../lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const db: SupabaseClient = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
let uid: string;
const today = todayKst();

beforeAll(async () => {
  const email = `edit-entry-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  uid = data.user.id;
  const login = await db.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
});
afterAll(async () => {
  if (uid) await admin.auth.admin.deleteUser(uid);
});

async function edit(id: number, name: string, amount: number) {
  const { error } = await db.rpc("edit_entry_classified", { p_id: id, p_date: today, p_name: name, p_amount: amount, p_kind: null });
  if (error) throw error;
  const row = await admin.from("entries").select("name,edited_at").eq("id", id).single();
  const log = await admin.from("entry_edits").select("old_name,old_amount").eq("entry_id", id).order("id");
  return { row: row.data!, log: log.data! };
}

it("logs a name-only edit without marking (수정됨)", async () => {
  const { data: id, error } = await db.rpc("add_entry_classified", { p_date: today, p_name: "MX Black", p_amount: 12000, p_kind: null });
  if (error) throw error;
  const renamed = await edit(id, "영화", 12000);
  expect(renamed.row).toMatchObject({ name: "영화", edited_at: null });
  expect(renamed.log).toEqual([{ old_name: "MX Black", old_amount: 12000 }]);

  const changed = await edit(id, "영화", 11000);
  expect(changed.row.edited_at).not.toBeNull();
  expect(changed.log).toHaveLength(2);

  const renamedAgain = await edit(id, "커피", 11000);
  expect(renamedAgain.row.edited_at).toBe(changed.row.edited_at);
  expect(renamedAgain.log).toHaveLength(3);
});
