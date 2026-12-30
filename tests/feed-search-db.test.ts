import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { searchOr, searchUserIds } from "../lib/feed-search";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const users: { id: string; db: SupabaseClient }[] = [];
async function makeUser() {
  const email = `search-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const user = { id: created.data.user.id, db };
  users.push(user);
  const login = await db.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  return user;
}

let owner: Awaited<ReturnType<typeof makeUser>>;
let friend: typeof owner;
let outsider: typeof owner;
beforeAll(async () => {
  [owner, friend, outsider] = await Promise.all([makeUser(), makeUser(), makeUser()]);
  const group = await owner.db.rpc("create_group", { group_name: "검색 테스트" });
  if (group.error) throw group.error;
  const join = await friend.db.rpc("join_group", { code: group.data.invite_code });
  if (join.error) throw join.error;

  const rows = [
    { user: owner, name: "예시 커피", plea: "커피" },
    { user: friend, name: "예시 차", plea: "커피 마셨어요" },
    { user: outsider, name: "비공개 커피", plea: "" },
    { user: owner, name: '예시 A*%_,"', plea: "" },
    { user: owner, name: "예시 A123", plea: "" },
  ];
  for (const row of rows) {
    const { error } = await row.user.db.rpc("add_entry", {
      p_date: "2025-01-01", p_name: row.name, p_amount: 100, p_plea: row.plea,
    });
    if (error) throw error;
  }
});
afterAll(async () => {
  await Promise.all(users.map(user => admin.auth.admin.deleteUser(user.id)));
});

it("searches names and excuses once, through the signed-in group's existing permissions", async () => {
  const ids = [owner.id, friend.id];
  const query = (userIds: string[], keyword: string) => owner.db.from("entries").select("name,user_id")
    .in("user_id", userIds).is("trashed_at", null).or(searchOr(keyword));
  const result = await query(searchUserIds("all", owner.id, ids, ""), "커피");
  expect(result.error).toBeNull();
  expect(result.data?.map(row => row.name).sort()).toEqual(["예시 커피","예시 차"].sort());
  const own = await query(searchUserIds("mine", owner.id, ids, ""), "커피");
  expect(own.data?.map(row => row.name)).toEqual(["예시 커피"]);
  const other = await query(searchUserIds("person", owner.id, ids, friend.id), "커피");
  expect(other.data?.map(row => row.name)).toEqual(["예시 차"]);
  const attempted = await query([outsider.id], "커피");
  expect(attempted.data).toEqual([]);
  for (const literal of ["A*", "%_", ',"']) {
    const special = await query(ids, literal);
    expect(special.error).toBeNull();
    expect(special.data?.map(row => row.name)).toEqual(['예시 A*%_,"']);
  }
});
