import type { FixedKind } from "@/lib/fixed-kind";
import { loadDueFixed } from "@/lib/fixed-due";
import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isDate, monthRange, rankBoard, todayKst } from "@/lib/ledger";
import { isProfileColor } from "@/lib/profile-colors";

// Explicit column list: seq is not readable by clients (column grants).
export const ENTRY_COLS =
  "id, user_id, date, name, amount, counted_amount, is_fixed, fixed_kind, display_order, plea, review_status, canceled_at, trashed_at, edited_at, created_at, installment_id, installment_no, installment:installments(months, mode, total, canceled_amount, paid_date)";

export type InstallmentInfo = { months: number; mode: "monthly" | "lump"; total: number; canceled_amount: number; paid_date: string };

export type Entry = {
  id: number;
  user_id: string;
  date: string;
  name: string;
  amount: number;
  counted_amount: number;
  is_fixed: boolean;
  fixed_kind: FixedKind | null;
  display_order: number | null;
  plea: string | null;
  review_status: "pending" | "confirmed";
  canceled_at: string | null;
  trashed_at: string | null;
  edited_at: string | null;
  created_at: string;
  installment_id: number | null;
  installment_no: number | null;
  installment: InstallmentInfo | null;
};

/** midJoin: joined this group during the shown month (not as its founder) → "이번 달 중간 참가" (rank as-is, label only). */
export type Member = { userId: string; nickname: string; avatarUrl: string | null; profileColor?: string; total: number; midJoin: boolean; joinedOn?: string };

/** Selected date from ?date=, else today (KST). Per-request render before reading the clock (Next 16). */
export async function pickDate(raw: unknown) {
  await connection();
  return isDate(raw) ? raw : todayKst();
}

export type Group = { id: string; name: string; created_by: string; invite_code: string; bot_image_url: string | null; is_auto: boolean; created_at: string };
/** Cookie that remembers which of my groups the screens show. */
export const GROUP_COOKIE = "bb_group";

/** Signed-in user + the group the screens show (cookie choice, else my first group; auto-created for a solo user). */
export async function session() {
  await connection(); // per-request render (Next 16): session cookie + auth clock
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  const userId = data.claims.sub as string;
  const { data: fallback, error } = await supabase.rpc("ensure_my_group");
  if (error) throw error;
  const { data: list } = await supabase.from("groups").select("id, name, created_by, invite_code, bot_image_url, is_auto, created_at").order("created_at");
  const groups = (list ?? []) as Group[];
  const chosen = (await cookies()).get(GROUP_COOKIE)?.value;
  const group = groups.find((g) => g.id === chosen) ?? (fallback as Group);
  return { supabase, userId, group, groups };
}

async function monthEntries(s: Awaited<ReturnType<typeof session>>, memberIds: string[], from: string, to: string) {
  const rows: unknown[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await s.supabase.from("entries").select(ENTRY_COLS)
      .in("user_id", memberIds.length ? memberIds : [s.userId]).gte("date", from).lte("date", to)
      .is("trashed_at", null).order("date", { ascending: false }).order("created_at", { ascending: false })
      .order("id", { ascending: false }).range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows as Entry[];
  }
}

export async function loadMonth(date: string) {
  const s = await session();
  const { from, to } = monthRange(date);
  const { data: memberRows, error: membersError } = await s.supabase.from("group_members").select("user_id, joined_at, profile_color, avatar_url").eq("group_id", s.group.id);
  if (membersError) throw membersError;
  const memberIds = (memberRows ?? []).map((r: { user_id: string }) => r.user_id);
  const [totals, entries, closes] = await Promise.all([
    s.supabase.rpc("group_month_totals", { gid: s.group.id, from_date: from, to_date: to }),
    monthEntries(s, memberIds, from, to < todayKst() ? to : todayKst()),
    s.supabase.from("day_closes").select("user_id, date").in("user_id", memberIds.length ? memberIds : [s.userId]).gte("date", from).lte("date", to < todayKst() ? to : todayKst()),
  ]);
  if (totals.error) throw totals.error;
  if (closes.error) throw closes.error;
  const groupCloses = (closes.data ?? []) as { user_id: string; date: string }[];
  const colors = new Map<string, string>();
  // 프로필 색은 그룹마다 따로 (group_members.profile_color).
  for (const row of (memberRows ?? []) as { user_id: string; profile_color: string | null }[]) {
    if (isProfileColor(row.profile_color)) colors.set(row.user_id, row.profile_color);
  }
  const joined = new Map((memberRows ?? []).map((r: { user_id: string; joined_at: string }) => [r.user_id, r.joined_at]));
  const avatars = new Map((memberRows ?? []).map((r: { user_id: string; avatar_url: string | null }) => [r.user_id, r.avatar_url]));
  const founded = Date.parse(s.group.created_at ?? "") + 60_000;
  const members: Member[] = (totals.data ?? []).map((r: { user_id: string; nickname: string; avatar_url: string | null; total: number }) => {
    const at = joined.get(r.user_id);
    const day = at ? todayKst(new Date(at)) : "";
    return {
      userId: r.user_id,
      nickname: r.nickname,
      avatarUrl: avatars.get(r.user_id) ?? null,
      profileColor: colors.get(r.user_id),
      total: Number(r.total),
      joinedOn: day || undefined,
      midJoin: !!at && day > from && day <= to && Date.parse(at) > founded,
    };
  });
  const board = rankBoard(members.map((m) => ({ userId: m.userId, total: m.total })));
  return {
    ...s,
    date,
    from,
    to,
    members,
    board,
    entries,
    groupCloses,
    closed: new Set(groupCloses.filter((c) => c.user_id === s.userId).map((c) => c.date)),
  };
}

export async function pendingCount() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return 0;
  const userId = data.claims.sub as string;
  const [entries, cancels] = await Promise.all([
    supabase.from("entries").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("review_status", "pending").is("trashed_at", null),
    supabase.from("push_events").select("id", { count: "exact", head: true })
      .eq("user_id", userId).in("kind", ["cancel", "withdrawal", "overseas"]).is("resolved_at", null),
  ]);
  const fixed = await loadDueFixed(supabase, userId).catch(() => new Map());
  return (entries.count ?? 0) + (cancels.count ?? 0) + (fixed.get(userId)?.length ?? 0);
}
