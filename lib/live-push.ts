import "server-only";
import { after } from "next/server";
import { monthRange, todayKst } from "./ledger";
import { overtakes, type LiveRank } from "./notify";
import { sendNotices, storeNotices } from "./push-send";
import { createAdminClient } from "./supabase/admin";

/** After a write that can move totals: tell anyone just overtaken. Runs after the response, never blocks or fails the write. */
// One check at a time per server instance: a loop of writes in one request must not announce the same pass twice.
let queue: Promise<void> = Promise.resolve();
export function checkOvertakesLater() {
  after(() => (queue = queue.then(checkOvertakes).catch((e) => console.error("overtake check", e))));
}

async function checkOvertakes() {
  const admin = createAdminClient();
  const today = todayKst();
  const { from } = monthRange(today);
  const [totals, previous] = await Promise.all([
    admin.rpc("cron_group_totals", { from_date: from, to_date: today }),
    admin.from("live_ranks").select("group_id, user_id, month, total"),
  ]);
  if (totals.error || previous.error) throw totals.error ?? previous.error;
  const names = await nicknames(admin);
  const { next, notices } = overtakes(totals.data, previous.data as LiveRank[], from, names);
  // Save first: a failed send must not announce the same pass again on the next write.
  const changed = next.filter((n) => !previous.data.some((p) => p.group_id === n.group_id && p.user_id === n.user_id
    && p.month === n.month && Number(p.total) === n.total));
  if (changed.length) {
    const { error } = await admin.from("live_ranks").upsert(changed, { onConflict: "group_id,user_id" });
    if (error) throw error;
  }
  if (!notices.size) return;
  await storeNotices(admin, "rank", notices);
  await sendNotices(admin, notices);
}

/** "groupId:userId" -> the name shown in that group (group nickname, else profile nickname). */
async function nicknames(admin: ReturnType<typeof createAdminClient>, userId?: string) {
  let members = admin.from("group_members").select("group_id, user_id, nickname");
  if (userId) members = members.eq("user_id", userId);
  const { data, error } = await members;
  if (error) throw error;
  const { data: profiles, error: profileError } = await admin.from("profiles").select("id, nickname").in("id", [...new Set(data.map((m) => m.user_id))]);
  if (profileError) throw profileError;
  const base = new Map(profiles.map((p) => [p.id, p.nickname as string]));
  return new Map(data.map((m) => [`${m.group_id}:${m.user_id}`, (m.nickname as string | null) ?? base.get(m.user_id) ?? "누군가"]));
}

/** A friend's reaction that just created an inbox line also goes out as a push, once per reactor, target and emoji. */
export function pushReactionLater(actorId: string, groupId: string, target: { entryId: number } | { day: string; owner: string }, value: string) {
  after(() => pushReaction(actorId, groupId, target, value).catch((e) => console.error("reaction push", e)));
}

async function pushReaction(actorId: string, groupId: string, target: { entryId: number } | { day: string; owner: string }, value: string) {
  const admin = createAdminClient();
  let query = admin.from("notifications").select("user_id, entry_id, created_at").eq("kind", "reaction")
    .eq("actor_id", actorId).eq("group_id", groupId).eq("value", value).is("read_at", null)
    .gte("created_at", new Date(Date.now() - 60_000).toISOString());
  query = "entryId" in target ? query.eq("entry_id", target.entryId) : query.eq("user_id", target.owner).eq("day", target.day).is("entry_id", null);
  const { data: rows, error } = await query.limit(1);
  if (error) throw error;
  const row = rows?.[0];
  if (!row) return;
  const key = "entryId" in target ? String(target.entryId) : `day:${target.day}`;
  const once = await admin.from("reaction_pushes")
    .upsert({ user_id: row.user_id, actor_id: actorId, target: key, value }, { onConflict: "user_id,actor_id,target,value", ignoreDuplicates: true })
    .select("user_id");
  if (once.error) throw once.error;
  if (!once.data.length) return;
  const [names, entry] = await Promise.all([
    nicknames(admin, actorId),
    "entryId" in target ? admin.from("entries").select("name").eq("id", target.entryId).maybeSingle() : null,
  ]);
  const name = names.get(`${groupId}:${actorId}`) ?? "누군가";
  const what = "entryId" in target ? `[${entry?.data?.name ?? "지출"}]` : `${Number(target.day.slice(5, 7))}월 ${Number(target.day.slice(8, 10))}일 빵원 카드`;
  const emoji = value.startsWith("custom:") ? "이모티콘" : value;
  await sendNotices(admin, new Map([[row.user_id, { title: `${name}님이 반응했어요`, body: `내 ${what}에 ${emoji}`, url: "/notifications" }]]));
}
