// Pure rules for web push: who gets told what (no I/O; cron routes do the sending).
import { rankBoard } from "./ledger";

export type GroupTotal = { group_id: string; group_name: string; user_id: string; total: number };
export type Snapshot = { group_id: string; user_id: string; month: string; rank: number };
/** badge: unread count for the app icon, filled in just before sending. */
export type Notice = { title: string; body: string; url: string; badge?: number; androidSystemDisplay?: boolean };
export type LiveRank = { group_id: string; user_id: string; month: string; total: number };

/**
 * Live overtakes: a member whose total changed since the last look (the mover) and who went from behind
 * someone to ahead of them tells that someone. A stale month resets quietly; members new to the group never
 * count as passing anyone. Returns the totals to store next. names: "groupId:userId" -> nickname there.
 */
export function overtakes(totals: GroupTotal[], previous: LiveRank[], month: string, names: Map<string, string>) {
  const before = new Map(previous.filter((p) => p.month === month).map((p) => [`${p.group_id}:${p.user_id}`, Number(p.total)]));
  const groups = new Map<string, GroupTotal[]>();
  for (const t of totals) groups.set(t.group_id, [...(groups.get(t.group_id) ?? []), t]);
  const next: LiveRank[] = [];
  const lines = new Map<string, string[]>();
  for (const [groupId, members] of groups) {
    const now = new Map(members.map((m) => [m.user_id, Number(m.total)]));
    const was = (id: string) => before.get(`${groupId}:${id}`);
    for (const m of members) next.push({ group_id: groupId, user_id: m.user_id, month, total: Number(m.total) });
    if (members.length < 2) continue;
    const rankNow = new Map(rankBoard(members.map((m) => ({ userId: m.user_id, total: Number(m.total) }))).map((r) => [r.userId, r.rank]));
    const known = members.filter((m) => was(m.user_id) !== undefined);
    const rankBefore = new Map(rankBoard(known.map((m) => ({ userId: m.user_id, total: was(m.user_id)! }))).map((r) => [r.userId, r.rank]));
    for (const mover of known) {
      const [from, to] = [was(mover.user_id)!, now.get(mover.user_id)!];
      if (from === to) continue;
      for (const passed of known) {
        if (passed.user_id === mover.user_id || was(passed.user_id) !== now.get(passed.user_id)) continue;
        const total = now.get(passed.user_id)!;
        if (!(from > total && to < total)) continue;
        lines.set(passed.user_id, [...(lines.get(passed.user_id) ?? []),
          `‘${mover.group_name}’ ${names.get(`${groupId}:${mover.user_id}`) ?? "누군가"}님이 나를 앞질렀어요. ${rankBefore.get(passed.user_id)}등 → ${rankNow.get(passed.user_id)}등`]);
      }
    }
  }
  const notices = new Map<string, Notice>();
  for (const [userId, list] of lines) {
    notices.set(userId, { title: "추월당했어요", body: `${list.join("\n")}\n거지..될거야?`, url: "/" });
  }
  return { next, notices };
}

/**
 * Compares this month's ranks with the last snapshot. A member is told only when the snapshot is from
 * the same month and the rank moved; groups of one are never told. Returns the new snapshots too.
 */
export function rankChanges(totals: GroupTotal[], snapshots: Snapshot[], month: string) {
  const previous = new Map(snapshots.map((s) => [`${s.group_id}:${s.user_id}`, s]));
  const groups = new Map<string, GroupTotal[]>();
  for (const t of totals) groups.set(t.group_id, [...(groups.get(t.group_id) ?? []), t]);
  const next: Snapshot[] = [];
  const lines = new Map<string, { text: string; worse: boolean }[]>();
  for (const [groupId, members] of groups) {
    const board = rankBoard(members.map((m) => ({ userId: m.user_id, total: Number(m.total) })));
    for (const { userId, rank } of board) {
      next.push({ group_id: groupId, user_id: userId, month, rank });
      const before = previous.get(`${groupId}:${userId}`);
      if (members.length < 2 || !before || before.month !== month || before.rank === rank) continue;
      lines.set(userId, [
        ...(lines.get(userId) ?? []),
        { text: `‘${members[0].group_name}’ ${before.rank}등 → ${rank}등`, worse: rank > before.rank },
      ]);
    }
  }
  const notices = new Map<string, Notice>();
  for (const [userId, list] of lines) {
    const worse = list.some((l) => l.worse);
    notices.set(userId, {
      title: worse ? "밤사이 순위가 밀렸어요" : "밤사이 순위가 올랐어요",
      body: `${list.map((l) => l.text).join("\n")}\n${worse ? "누가 아끼고 있어요. 거지..될거야?" : "오, 올라갔어요. 이대로만 가요."}`,
      url: "/",
    });
  }
  return { next, notices };
}

export const reminderNotice: Notice = {
  title: "오늘 장부 아직 안 닫으셨네요",
  body: "거지..될거야? 오늘 지출 확인하고 하루를 마감해 주세요.",
  url: "/",
};

/** Nag for fixed costs that were due by now but are still not registered this month. */
export function fixedDueNotice(names: string[]): Notice {
  const shown = names.length > 2 ? `${names.slice(0, 2).join(", ")} 외 ${names.length - 2}건` : names.join(", ");
  return { title: `고정비 ${names.length}건 아직 등록 안 했어요`, body: `${shown} — 낼 날짜가 지났어요. 수신함에서 확인해 주세요.`, url: "/inbox?tab=fixed" };
}

// Browser push services only: the cron server POSTs to this URL, so anything else would be SSRF.
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_SUFFIXES = [".push.apple.com", ".notify.windows.com"];
export function isPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    return url.protocol === "https:" && url.port === "" && !url.username && !url.password
      && (PUSH_HOSTS.includes(host) || PUSH_SUFFIXES.some((s) => host.endsWith(s)));
  } catch {
    return false;
  }
}

/** Unique group members who have not closed today. */
export const reminderTargets = (members: string[], closedToday: string[]) => {
  const closed = new Set(closedToday);
  return [...new Set(members)].filter((id) => !closed.has(id));
};
