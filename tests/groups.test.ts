// Integration test against the real Supabase project: invites and multiple groups.
// Creates 3 throwaway users and deletes them afterwards.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const run = crypto.randomUUID().slice(0, 8);
type User = { id: string; db: SupabaseClient };
const u: Record<"owner" | "friend" | "third", User> = {} as never;

async function makeUser(tag: string): Promise<User> {
  const email = `grp-${run}-${tag}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: `그룹${tag}` } });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { id: data.user.id, db };
}

const myGroups = async (x: User) => {
  const { data } = await admin.from("group_members").select("group_id, groups(name, is_auto, created_by)").eq("user_id", x.id);
  return (data ?? []) as unknown as { group_id: string; groups: { name: string; is_auto: boolean; created_by: string } }[];
};

beforeAll(async () => {
  u.owner = await makeUser("owner");
  u.friend = await makeUser("friend");
  u.third = await makeUser("third");
});

afterAll(async () => {
  for (const x of Object.values(u)) if (x) await admin.auth.admin.deleteUser(x.id);
});

describe("multiple groups and invites", () => {
  let crew: { id: string; invite_code: string };

  it("first visit gets an auto solo group", async () => {
    const { data } = await u.friend.db.rpc("ensure_my_group");
    expect(data.is_auto).toBe(true);
    expect(await myGroups(u.friend)).toHaveLength(1);
  });

  it("making a real group replaces my auto solo group", async () => {
    await u.owner.db.rpc("ensure_my_group");
    const { data, error } = await u.owner.db.rpc("create_group", { group_name: "대학 친구" });
    expect(error).toBeNull();
    crew = data;
    const groups = await myGroups(u.owner);
    expect(groups.map((g) => g.groups.name)).toEqual(["대학 친구"]);
  });

  it("invite preview shows name and member count before joining", async () => {
    const { data } = await u.friend.db.rpc("invite_preview", { code: crew.invite_code });
    expect(data[0]).toMatchObject({ name: "대학 친구", members: 1, already_member: false });
  });

  it("joining by invite drops my auto solo group; joining twice is harmless", async () => {
    expect((await u.friend.db.rpc("join_group", { code: crew.invite_code })).error).toBeNull();
    expect((await u.friend.db.rpc("join_group", { code: crew.invite_code })).error).toBeNull();
    expect((await myGroups(u.friend)).map((g) => g.group_id)).toEqual([crew.id]);
  });

  it("I can be in several groups; each keeps its own members", async () => {
    const { data: work } = await u.friend.db.rpc("create_group", { group_name: "회사" });
    expect((await myGroups(u.friend)).map((g) => g.groups.name).sort()).toEqual(["대학 친구", "회사"].sort());
    const { data: members } = await u.owner.db.from("group_members").select("user_id").eq("group_id", work.id);
    expect(members).toEqual([]); // owner isn't in 회사, so can't even see its members
  });

  it("only the owner changes or clears their color, and group members can read it", async () => {
    const ownerId = u.owner.id;
    const change = (db: SupabaseClient, color: string | null) => db.from("profiles")
      .update({ profile_color: color }).eq("id", ownerId).select("profile_color");
    const read = (db: SupabaseClient) => db.from("profiles").select("profile_color").eq("id", ownerId);
    expect((await change(u.owner.db, "#a9ddff")).data).toEqual([{ profile_color: "#a9ddff" }]);
    expect((await read(u.friend.db)).data).toEqual([{ profile_color: "#a9ddff" }]);
    expect((await read(u.third.db)).data).toEqual([]);
    expect((await change(u.friend.db, "#ffd2ab")).data).toEqual([]);
    expect((await change(u.owner.db, "invalid")).error?.code).toBe("23514");
    expect((await change(u.owner.db, "#d9bbff")).data).toEqual([{ profile_color: "#d9bbff" }]);
    expect((await change(u.owner.db, null)).data).toEqual([{ profile_color: null }]);
    expect((await read(u.friend.db)).data).toEqual([{ profile_color: null }]);
  });

  it("bad invite code fails; only the creator can change the link", async () => {
    expect((await u.third.db.rpc("join_group", { code: "nope" })).error).not.toBeNull();
    expect((await u.friend.db.rpc("regenerate_invite_code", { gid: crew.id })).error).not.toBeNull();
    const { data: code } = await u.owner.db.rpc("regenerate_invite_code", { gid: crew.id });
    expect((await u.third.db.rpc("join_group", { code: crew.invite_code })).error).not.toBeNull(); // old link dead
    crew.invite_code = code;
  });

  it("leaving: creator hands over to the oldest member; last one out deletes the group", async () => {
    await u.owner.db.from("group_members").delete().eq("group_id", crew.id).eq("user_id", u.owner.id);
    expect((await admin.from("group_members").select("user_id").eq("group_id", crew.id)).data).toHaveLength(2); // direct delete did nothing
    expect((await u.owner.db.rpc("leave_group", { gid: crew.id })).error).toBeNull();
    const { data: g } = await admin.from("groups").select("created_by").eq("id", crew.id).single();
    expect(g?.created_by).toBe(u.friend.id);
    await u.friend.db.rpc("leave_group", { gid: crew.id });
    expect((await admin.from("groups").select("id").eq("id", crew.id)).data).toEqual([]);
  });

  it("renaming my auto group keeps it when I join another group", async () => {
    const solo = await makeUser("solo");
    try {
      const { data: g } = await solo.db.rpc("ensure_my_group");
      expect((await solo.db.rpc("rename_group", { gid: g.id, new_name: "우리 집" })).error).toBeNull();
      expect((await u.friend.db.rpc("rename_group", { gid: g.id, new_name: "남의 집" })).error).not.toBeNull();
      const { data: other } = await u.owner.db.rpc("create_group", { group_name: "초대용" });
      await solo.db.rpc("join_group", { code: other.invite_code });
      expect((await myGroups(solo)).map((x) => x.groups.name).sort()).toEqual(["우리 집", "초대용"].sort());
    } finally {
      await admin.auth.admin.deleteUser(solo.id);
    }
  });

  it("someone joining my auto group turns it into a real group (kept when I join elsewhere)", async () => {
    const { data: solo } = await u.third.db.rpc("ensure_my_group");
    const { data: inv } = await admin.from("groups").select("invite_code").eq("id", solo.id).single();
    await u.owner.db.rpc("join_group", { code: inv!.invite_code });
    const { data: other } = await u.owner.db.rpc("create_group", { group_name: "또 다른" });
    await u.third.db.rpc("join_group", { code: other.invite_code });
    expect((await myGroups(u.third)).map((g) => g.group_id)).toContain(solo.id);
  });
});
