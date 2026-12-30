import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMOJI_BUCKET, emojiImageType, emojiPath, groupEmojiName, unicodeReaction } from "../lib/group-reactions";
import { todayKst } from "../lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const users: { db: SupabaseClient; id: string }[] = [];
const uploaded: string[] = [];
const day = todayKst();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=", "base64");
// Two 1×1 frames, each with a 100ms delay, using different palette colors.
const gif = Buffer.from("47494638396101000100800000000000ffffff"
  + "21f904000a0000002c0000000001000100000202440100"
  + "21f904000a0000002c00000000010001000002024c01003b", "hex");

async function makeUser() {
  const email = `emoji-${crypto.randomUUID()}@example.test`;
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

it("assigns numbered names independently of the uploaded filename", () => {
  expect(groupEmojiName(1)).toBe("이모티콘 1");
  expect(groupEmojiName(50)).toBe("이모티콘 50");
});

it("accepts PNG, GIF and individual emoji graphemes", () => {
  expect(emojiImageType(png)).toBe("png");
  expect(emojiImageType(gif)).toBe("gif");
  expect(emojiImageType(Buffer.from("<svg/>"))).toBeNull();
  expect(unicodeReaction("👍️")).toBe("👍");
  expect(unicodeReaction("👩🏽‍💻")).toBe("👩🏽‍💻");
  expect(unicodeReaction("🇰🇷")).toBe("🇰🇷");
  expect(unicodeReaction("한글")).toBeNull();
  expect(unicodeReaction("👏👏")).toBeNull();
});

describe("group emoji and reactions", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let friend: typeof owner;
  let outsider: typeof owner;
  let groupId: string;
  let otherId: string;

  function set(db: SupabaseClient, group: string, reaction: string, enabled: boolean, customId: string | null = null) {
    return db.rpc("set_day_reaction", { gid: group, target: owner.id, on_day: day, reaction, custom_id: customId, enabled });
  }

  function read(db: SupabaseClient, group: string) {
    return db.rpc("month_day_reactions", { gid: group, from_day: day, to_day: day });
  }

  beforeAll(async () => {
    [owner, friend, outsider] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    const created = await owner.db.rpc("create_group", { group_name: "반응 테스트" });
    if (created.error) throw created.error;
    groupId = created.data.id;
    const joined = await friend.db.rpc("join_group", { code: created.data.invite_code });
    if (joined.error) throw joined.error;
    const other = await friend.db.rpc("create_group", { group_name: "다른 그룹" });
    if (other.error) throw other.error;
    otherId = other.data.id;
    const joinedOther = await owner.db.rpc("join_group", { code: other.data.invite_code });
    if (joinedOther.error) throw joinedOther.error;
    const closed = await owner.db.from("day_closes").insert({ date: day });
    if (closed.error) throw closed.error;
  }, 30000);

  afterAll(async () => {
    if (uploaded.length) await admin.storage.from(EMOJI_BUCKET).remove(uploaded);
    await Promise.all(users.map(({ id }) => admin.auth.admin.deleteUser(id)));
  }, 30000);

  it("adds, counts and cancels a reaction on a friend's 빵원, isolated by group", async () => {
    expect((await set(outsider.db, groupId, "👍", true)).error?.code).toBe("42501");
    expect((await set(owner.db, groupId, "👍", true)).error).toBeNull();
    expect((await read(owner.db, groupId)).data).toMatchObject([{ value: "👍", count: 1, mine: true }]);
    expect((await set(friend.db, groupId, "👍", true)).error).toBeNull();
    expect((await set(friend.db, groupId, "👍", true)).error).toBeNull();
    expect((await read(owner.db, groupId)).data).toMatchObject([{ value: "👍", count: 2, mine: true }]);
    expect((await read(friend.db, groupId)).data).toMatchObject([{ value: "👍", count: 2, mine: true }]);
    expect((await read(friend.db, otherId)).data).toEqual([]);
    expect((await read(outsider.db, groupId)).data).toEqual([]);
    expect((await set(friend.db, groupId, "👍", false)).error).toBeNull();
    expect((await read(friend.db, groupId)).data).toMatchObject([{ value: "👍", count: 1, mine: false }]);
    expect((await set(owner.db, groupId, "👍", false)).error).toBeNull();
    expect((await read(owner.db, groupId)).data).toEqual([]);
  }, 30000);

  it("preserves the animated GIF bytes, restricts downloads, and removes related reactions", async () => {
    const id = crypto.randomUUID();
    const path = emojiPath(groupId, id, "gif");
    uploaded.push(path);
    expect((await admin.storage.from(EMOJI_BUCKET).upload(path, gif, { contentType: "image/gif", cacheControl: "0" })).error).toBeNull();
    const args = { gid: groupId, eid: id, actor: friend.id, label: "움짤", extension: "gif" };
    expect((await outsider.db.rpc("register_group_emoji", args)).error).not.toBeNull();
    expect((await admin.rpc("register_group_emoji", args)).error).toBeNull();
    expect((await admin.rpc("register_group_emoji", { ...args, eid: crypto.randomUUID() })).error?.code).toBe("23505");
    expect((await outsider.db.from("group_emojis").select("id").eq("id", id)).data).toEqual([]);
    expect((await owner.db.from("group_emojis").select("id").eq("id", id)).data).toEqual([{ id }]);
    expect((await outsider.db.storage.from(EMOJI_BUCKET).download(path)).error).not.toBeNull();
    expect((await owner.db.storage.from(EMOJI_BUCKET).download(path)).error).not.toBeNull();
    const response = await admin.storage.from(EMOJI_BUCKET).download(path);
    expect(response.error).toBeNull();
    expect(Buffer.from(await response.data!.arrayBuffer())).toEqual(gif);
    const reaction = `custom:${id}`;
    expect((await set(friend.db, otherId, reaction, true, id)).error?.code).toBe("23503");
    expect((await set(friend.db, groupId, reaction, true, id)).error).toBeNull();
    expect((await read(owner.db, groupId)).data).toMatchObject([{ value: reaction, count: 1 }]);
    expect((await outsider.db.rpc("remove_group_emoji", { gid: groupId, eid: id })).data).toBeNull();
    expect((await owner.db.rpc("remove_group_emoji", { gid: groupId, eid: id })).data).toBe("gif");
    expect((await read(owner.db, groupId)).data).toEqual([]);
    expect((await owner.db.from("group_emojis").select("id").eq("id", id)).data).toEqual([]);
    expect((await admin.storage.from(EMOJI_BUCKET).remove([path])).error).toBeNull();
  }, 30000);
});
