import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayKst } from "../lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const users: { db: SupabaseClient; id: string }[] = [];
const day = todayKst();

async function makeUser() {
  const email = `notify-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const user = { db, id: created.data.user.id };
  users.push(user);
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return user;
}

describe("notifications", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let friend: typeof owner;
  let groupId: string;
  let entryId: number;

  const mine = async (db: SupabaseClient) => {
    const { data, error } = await db.rpc("my_notifications");
    if (error) throw error;
    return data as { id: number; kind: string; actor_name: string; entry_id: number | null; day: string | null; value: string; read_at: string | null; gone: boolean }[];
  };
  const reactEntry = (db: SupabaseClient, reaction: string, enabled: boolean) =>
    db.rpc("set_entry_reaction", { gid: groupId, target_entry: entryId, reaction, custom_id: null, enabled });
  const reactDay = (db: SupabaseClient, reaction: string, enabled: boolean) =>
    db.rpc("set_day_reaction", { gid: groupId, target: owner.id, on_day: day, reaction, custom_id: null, enabled });

  beforeAll(async () => {
    [owner, friend] = await Promise.all([makeUser(), makeUser()]);
    const created = await owner.db.rpc("create_group", { group_name: "알림 테스트" });
    if (created.error) throw created.error;
    groupId = created.data.id;
    const joined = await friend.db.rpc("join_group", { code: created.data.invite_code });
    if (joined.error) throw joined.error;
    const entry = await owner.db.rpc("add_entry", { p_date: day, p_name: "예시 커피", p_amount: 4500 });
    if (entry.error) throw entry.error;
    entryId = entry.data;
  }, 30000);

  afterAll(async () => {
    await Promise.all(users.map(({ id }) => admin.auth.admin.deleteUser(id)));
  }, 30000);

  it("tells the entry owner once per friend reaction, never for my own", async () => {
    expect((await reactEntry(owner.db, "👍", true)).error).toBeNull();
    expect(await mine(owner.db)).toEqual([]);
    expect((await reactEntry(friend.db, "👍", true)).error).toBeNull();
    const [n, ...rest] = await mine(owner.db);
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ kind: "reaction", entry_id: entryId, value: "👍", read_at: null, gone: false });
    expect(await mine(friend.db)).toEqual([]);
  });

  it("drops an unread notice when the reaction is removed, keeps a read one without duplicates", async () => {
    expect((await reactEntry(friend.db, "👍", false)).error).toBeNull();
    expect(await mine(owner.db)).toEqual([]);
    expect((await reactEntry(friend.db, "👍", true)).error).toBeNull();
    const [n] = await mine(owner.db);
    expect((await owner.db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id)).error).toBeNull();
    expect((await reactEntry(friend.db, "👍", false)).error).toBeNull();
    expect((await reactEntry(friend.db, "👍", true)).error).toBeNull();
    const after = await mine(owner.db);
    expect(after).toHaveLength(1);
    expect(after[0].read_at).not.toBeNull();
  });

  it("tells the owner about a reaction on their day card", async () => {
    const closed = await owner.db.from("day_closes").insert({ date: day });
    expect(closed.error).toBeNull();
    expect((await reactDay(owner.db, "🔥", true)).error).toBeNull();
    expect((await reactDay(friend.db, "🔥", true)).error).toBeNull();
    expect((await mine(owner.db)).filter((n) => n.day === day)).toMatchObject([{ entry_id: null, value: "🔥" }]);
    expect((await reactDay(friend.db, "🔥", false)).error).toBeNull();
    expect((await mine(owner.db)).filter((n) => n.day === day)).toEqual([]);
  });

  it("lets only the owner read, mark and delete; nobody inserts or edits other columns", async () => {
    const [n] = await mine(owner.db);
    expect((await friend.db.from("notifications").select("id").eq("id", n.id)).data).toEqual([]);
    expect((await friend.db.from("notifications").update({ read_at: null }).eq("id", n.id).select()).data).toEqual([]);
    expect((await friend.db.from("notifications").delete().eq("id", n.id).select()).data).toEqual([]);
    expect((await friend.db.from("notifications").insert({ user_id: owner.id, kind: "rank", title: "가짜" })).error).not.toBeNull();
    expect((await owner.db.from("notifications").update({ title: "바꿈" }).eq("id", n.id)).error).not.toBeNull();
    expect((await owner.db.from("notifications").delete().eq("id", n.id)).error).toBeNull();
    expect(await mine(owner.db)).toEqual([]);
  });

  it("marks a notice gone once its entry is trashed", async () => {
    expect((await reactEntry(friend.db, "👎", true)).error).toBeNull();
    expect((await owner.db.rpc("set_entry_trashed", { p_id: entryId, p_trashed: true })).error).toBeNull();
    expect(await mine(owner.db)).toMatchObject([{ value: "👎", gone: true }]);
  });
});

describe("server-only push tables", () => {
  it("hides live_ranks and reaction_pushes from signed-in users but lets the server use them", async () => {
    const user = await makeUser();
    for (const table of ["live_ranks", "reaction_pushes"]) {
      const read = await user.db.from(table).select("*").limit(1);
      expect(read.error?.code).toBe("42501");
      expect((await admin.from(table).select("*").limit(1)).error).toBeNull();
    }
    const once = { user_id: user.id, actor_id: user.id, target: "day:2026-12-01", value: "👍" };
    const first = await admin.from("reaction_pushes").upsert(once, { onConflict: "user_id,actor_id,target,value", ignoreDuplicates: true }).select("user_id");
    const again = await admin.from("reaction_pushes").upsert(once, { onConflict: "user_id,actor_id,target,value", ignoreDuplicates: true }).select("user_id");
    expect(first.data).toHaveLength(1);
    expect(again.data).toHaveLength(0);
    await admin.auth.admin.deleteUser(user.id);
  });
});
