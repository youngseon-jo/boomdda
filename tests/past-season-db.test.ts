import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, expect, it } from "vitest";
import { addMonths, monthRange, todayKst } from "../lib/ledger";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const users: { id: string; db: SupabaseClient }[] = [];
async function user() {
  const email = `season-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const result = { id: created.data.user.id, db };
  users.push(result);
  const login = await db.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  return result;
}
afterAll(async () => { for (const user of users) await admin.auth.admin.deleteUser(user.id); });

it("notifies every group member once for a historical bulk ranking change and keeps the future rule", async () => {
  const [a,b,c] = await Promise.all([user(),user(),user()]);
  const group = await a.db.rpc("create_group", { group_name: "시즌 변경 테스트" });
  if (group.error) throw group.error;
  for (const friend of [b,c]) {
    const joined = await friend.db.rpc("join_group", { code: group.data.invite_code });
    if (joined.error) throw joined.error;
  }
  const { from,to } = monthRange(addMonths(todayKst().slice(0,7) + "-01", -1));
  const current = todayKst();
  const add = async (db: SupabaseClient, name: string, amount: number, kind: string|null, date: string) => {
    const r = await db.rpc("add_entry_classified", {p_date:date,p_name:name,p_amount:amount,p_kind:kind});
    if (r.error) throw r.error;
    return r.data as number;
  };
  await add(a.db,"예시 구독",700,"survival",from);
  await add(a.db,"예시 멤버십",600,"survival",from);
  await add(a.db,"예시 식사",100,null,from);
  await add(b.db,"예시 지출",900,null,from);
  const futureId = await add(a.db,"예시 구독",700,"survival",current);
  const days = Array.from({length:Number(to.slice(8))-1},(_,i)=>({date:`${from.slice(0,7)}-${String(i+2).padStart(2,"0")}`}));
  for (const owner of [a,b]) {
    const closed = await owner.db.from("day_closes").insert(days);
    if (closed.error) throw closed.error;
  }
  for (const recipient of [a,b,c]) await recipient.db.from("notifications").delete().eq("group_id",group.data.id);
  const review = await a.db.rpc("review_fixed_kinds_for_month", {p_month:from,p_rows:[{name:"예시 구독",kind:"choice"},{name:"예시 멤버십",kind:"choice"}]});
  expect(review.error).toBeNull();
  const past = await a.db.from("entries").select("fixed_kind").eq("user_id",a.id).eq("date",from).in("name",["예시 구독","예시 멤버십"]);
  expect(past.data?.map(x=>x.fixed_kind)).toEqual(["choice","choice"]);
  expect((await a.db.from("entries").select("fixed_kind").eq("id",futureId).single()).data?.fixed_kind).toBe("survival");
  for (const recipient of [a,b,c]) {
    const notices = await recipient.db.from("notifications").select("url,kind,group_id").eq("group_id",group.data.id).eq("kind","rank");
    expect(notices.error).toBeNull();
    expect(notices.data).toEqual([{url:`/season?month=${from.slice(0,7)}`,kind:"rank",group_id:group.data.id}]);
  }
  // No additional notice for a repeat or a classification that leaves the relative ranks intact.
  expect((await a.db.rpc("review_fixed_kinds_for_month", {p_month:from,p_rows:[{name:"예시 구독",kind:"choice"}]})).error).toBeNull();
  expect((await a.db.from("notifications").select("id").eq("group_id",group.data.id).eq("kind","rank")).data).toHaveLength(1);
});
