"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDate, monthRange } from "@/lib/ledger";
import { nugaError, nugaGroupList, encodeNuga, parseNugaRequest, type NugaPreview } from "@/lib/nuga-link";
import { checkOvertakesLater } from "@/lib/live-push";
import { createClient } from "@/lib/supabase/server";

async function db() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return { supabase, userId: data.claims.sub as string };
}

/** 그달에 정산할 수 있는 내 지출. 할부·고정비·취소·휴지통과 이미 연결한 것은 뺀다. taken은 그달에 이미 반영한 건수. */
export async function nugaCandidates(date: string) {
  if (!isDate(date)) throw new Error("날짜를 읽지 못했어요.");
  const { from, to } = monthRange(date);
  const { supabase, userId } = await db();
  const [entries, links, canceled] = await Promise.all([
    supabase.from("entries").select("id, name, amount, date").eq("user_id", userId)
      .gte("date", from).lte("date", to).gt("amount", 0).eq("is_fixed", false)
      .is("installment_id", null).is("canceled_at", null).is("trashed_at", null)
      .order("date", { ascending: false }).order("id", { ascending: false }),
    supabase.from("nuga_links").select("entry_id, original_amount, entries!inner(date)").eq("user_id", userId)
      .gte("entries.date", from).lte("entries.date", to),
    supabase.from("entry_cancellations").select("entry_id, entries!inner(date)").is("reverted_at", null)
      .gte("entries.date", from).lte("entries.date", to),
  ]);
  if (entries.error || links.error || canceled.error) throw new Error("기록을 불러오지 못했어요.");
  const skip = new Set([...links.data, ...canceled.data].map((row) => row.entry_id as number));
  return {
    rows: (entries.data as { id: number; name: string; amount: number; date: string }[]).filter((e) => !skip.has(e.id)),
    // 반영하면서 새로 적은 기록(original_amount 없음)은 세지 않는다.
    taken: links.data.filter((l) => l.original_amount !== null).length,
  };
}

/** 내가 들어 있는 그룹과 멤버 닉네임. 읽을 수 있는 범위는 RLS가 정한다. */
export async function nugaGroups() {
  const { supabase, userId } = await db();
  const [groups, members] = await Promise.all([
    supabase.from("groups").select("id, name").order("created_at"),
    supabase.from("group_members").select("group_id, user_id, nickname").order("joined_at"),
  ]);
  if (groups.error || members.error) throw new Error("그룹을 불러오지 못했어요.");
  const profiles = await supabase.from("profiles").select("id, nickname").in("id", [...new Set(members.data.map((m) => m.user_id as string))]);
  if (profiles.error) throw new Error("그룹을 불러오지 못했어요.");
  return nugaGroupList(groups.data, members.data, profiles.data, userId);
}

/** 미리보기에 보여 줄, 지금 붐따에 있는 내 기록. */
export async function nugaPreview(ids: number[], items: string[], key: string): Promise<NugaPreview> {
  const { supabase, userId } = await db();
  const select = () => supabase.from("nuga_links").select("item, gathering, entry_id, original_amount, applied_amount, original_name, applied_name").eq("user_id", userId);
  // 모임에서 지운 지출도 되돌려지므로, 같은 모임의 연결까지 함께 읽는다.
  const [byItem, byKey] = await Promise.all([select().in("item", items.slice(0, 200)), select().eq("gathering", key.slice(0, 40))]);
  if (byItem.error || byKey.error) throw new Error("연동 기록을 불러오지 못했어요.");
  const links = [...new Map([...byItem.data, ...byKey.data].map((l) => [l.item as string, l])).values()];
  const wanted = [...ids, ...links.map((l) => l.entry_id as number)].slice(0, 400);
  const entries = await supabase.from("entries").select("id, name, amount, date").eq("user_id", userId).in("id", wanted);
  if (entries.error) throw new Error("기록을 불러오지 못했어요.");
  return {
    links: links as NugaPreview["links"],
    entries: entries.data as NugaPreview["entries"],
  };
}

/** 확인을 누른 뒤에만 부른다. seen은 확인 화면에서 본 기록. 성공하면 돌아갈 주소, 아니면 이유. */
export async function nugaRun(hash: string, seen: Record<string, { name: string; amount: number }>): Promise<{ url: string } | { error: string }> {
  const { supabase } = await db();
  const request = parseNugaRequest(hash, process.env.NEXT_PUBLIC_NUGA_ORIGIN ?? "");
  if (!request || (request.type !== "apply" && request.type !== "revert")) return { error: "요청을 읽지 못했어요." };
  const { error } = request.type === "apply"
    ? await supabase.rpc("nuga_apply", { p_gathering: request.key, p_items: request.items, p_keep: request.keep, p_seen: seen ?? {} })
    : await supabase.rpc("nuga_revert", { p_gathering: request.key, p_keep: request.keep, p_seen: seen ?? {} });
  if (error) return { error: nugaError(error.message) };
  checkOvertakesLater();
  revalidatePath("/", "layout");
  return { url: `${request.back}#boomdda=${encodeNuga({ state: request.state, done: request.type })}` };
}
