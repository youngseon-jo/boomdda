// Integration test against the real Supabase project: per-group nickname/photo/color.
// Creates 2 throwaway users and deletes them afterwards.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const run = crypto.randomUUID().slice(0, 8);
type User = { id: string; db: SupabaseClient };
let me: User;
let friend: User;
let a: { id: string; invite_code: string };
let b: { id: string; invite_code: string };

async function makeUser(tag: string): Promise<User> {
  const email = `gp-${run}-${tag}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name: `기본${tag}` } });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { id: data.user.id, db };
}

const today = new Date().toISOString().slice(0, 10);
const shownIn = async (viewer: User, gid: string, who: string) => {
  const { data, error } = await viewer.db.rpc("group_month_totals", { gid, from_date: today, to_date: today });
  if (error) throw error;
  return (data as { user_id: string; nickname: string; avatar_url: string | null }[]).find((r) => r.user_id === who);
};
const colorIn = async (viewer: User, gid: string, who: string) =>
  (await viewer.db.from("group_members").select("profile_color").eq("group_id", gid).eq("user_id", who).single()).data?.profile_color;

beforeAll(async () => {
  me = await makeUser("me");
  friend = await makeUser("friend");
  a = (await me.db.rpc("create_group", { group_name: "대학" })).data;
  b = (await me.db.rpc("create_group", { group_name: "회사" })).data;
  await friend.db.rpc("join_group", { code: a.invite_code });
});

afterAll(async () => {
  for (const x of [me, friend]) if (x) await admin.auth.admin.deleteUser(x.id);
});

describe("per-group profile", () => {
  it("new groups start from the default profile", async () => {
    const { data: p } = await admin.from("profiles").select("nickname").eq("id", me.id).single();
    expect((await shownIn(me, a.id, me.id))?.nickname).toBe(p!.nickname);
    expect((await shownIn(friend, a.id, friend.id))?.nickname).toBeTruthy();
  });

  it("changing one group leaves the others alone, and group mates see it", async () => {
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "nickname", value: " 대학 닉 " })).error).toBeNull();
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "avatar_url", value: "https://example.com/a.png" })).error).toBeNull();
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "profile_color", value: "#A9DDFF" })).error).toBeNull();
    expect(await shownIn(friend, a.id, me.id)).toMatchObject({ nickname: "대학 닉", avatar_url: "https://example.com/a.png" });
    expect(await colorIn(friend, a.id, me.id)).toBe("#a9ddff");
    expect((await shownIn(me, b.id, me.id))?.nickname).not.toBe("대학 닉");
    expect(await colorIn(me, b.id, me.id)).toBeNull();
  });

  it("clears color with null", async () => {
    await me.db.rpc("set_group_profile", { gid: a.id, field: "profile_color", value: null });
    expect(await colorIn(me, a.id, me.id)).toBeNull();
  });

  it("rejects bad values, unknown fields and groups you are not in", async () => {
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "nickname", value: "  " })).error?.code).toBe("22023");
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "nickname", value: "가".repeat(21) })).error?.code).toBe("22023");
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "profile_color", value: "red" })).error?.code).toBe("22023");
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "avatar_url", value: "javascript:alert(1)" })).error?.code).toBe("22023");
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "group_id", value: b.id })).error?.code).toBe("22023");
    expect((await friend.db.rpc("set_group_profile", { gid: b.id, field: "nickname", value: "침입" })).error?.code).toBe("42501");
  });

  it("members cannot edit their membership row directly", async () => {
    await friend.db.from("group_members").update({ nickname: "직접" }).eq("group_id", a.id).eq("user_id", friend.id);
    expect((await shownIn(friend, a.id, friend.id))?.nickname).not.toBe("직접");
  });

  it("use everywhere copies this group's profile to all groups and the default", async () => {
    expect((await me.db.rpc("use_group_profile_everywhere", { gid: a.id })).error).toBeNull();
    expect((await shownIn(me, b.id, me.id))?.nickname).toBe("대학 닉");
    const { data: p } = await admin.from("profiles").select("nickname, avatar_url").eq("id", me.id).single();
    expect(p).toEqual({ nickname: "대학 닉", avatar_url: "https://example.com/a.png" });
  });

  it("clearing a photo leaves a null group avatar even when the default and another group have a photo", async () => {
    expect((await me.db.rpc("set_group_profile", { gid: a.id, field: "avatar_url", value: null })).error).toBeNull();
    const { data, error } = await friend.db.from("group_members").select("avatar_url")
      .eq("group_id", a.id).eq("user_id", me.id).single();
    expect(error).toBeNull();
    expect(data?.avatar_url).toBeNull();
    expect((await shownIn(me, b.id, me.id))?.avatar_url).toBe("https://example.com/a.png");
  });
});
