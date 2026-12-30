// Pure rules for the in-app notification list: grouping, wording, where a tap goes, relative time.

export type NotificationRow = {
  id: number; kind: "reaction" | "rank" | "close"; group_id: string | null; actor_name: string | null;
  entry_id: number | null; entry_name: string | null; entry_date: string | null; day: string | null; value: string | null;
  title: string | null; body: string | null; url: string | null; created_at: string; read_at: string | null; gone: boolean;
};

export type NotificationLine = {
  key: string; ids: number[]; kind: NotificationRow["kind"]; groupId: string | null; text: string; detail: string | null;
  values: string[]; href: string | null; unread: boolean; createdAt: string;
};

type KeyFields = Pick<NotificationRow, "id" | "kind" | "group_id" | "entry_id" | "day">;
/** Reactions on one target share a line; every other notice is its own line. */
const lineKey = (r: KeyFields) => r.kind === "reaction" ? `r:${r.group_id}:${r.entry_id ?? `d${r.day}`}` : `n:${r.id}`;

/** Unread lines per user (the number the bell and the app icon show). */
export function unreadLineCounts(rows: (KeyFields & { user_id: string })[]) {
  const keys = new Map<string, Set<string>>();
  for (const r of rows) keys.set(r.user_id, (keys.get(r.user_id) ?? new Set()).add(lineKey(r)));
  return new Map([...keys].map(([user, set]) => [user, set.size]));
}

/** "별·달·해 외 2명" — first three names in order, the rest counted. */
export function joinNames(names: string[]) {
  return names.length > 3 ? `${names.slice(0, 3).join("·")} 외 ${names.length - 3}명` : names.join("·");
}

/**
 * Reactions on the same target (one entry, or one 빵원 card) become one line listing who reacted with what;
 * rank and close notices stay one line each. Rows come newest first and lines keep that order.
 */
export function groupNotifications(rows: NotificationRow[]): NotificationLine[] {
  const lines = new Map<string, NotificationLine & { names: string[] }>();
  for (const r of rows) {
    const key = lineKey(r);
    let line = lines.get(key);
    if (!line) {
      line = { key, ids: [], kind: r.kind, groupId: r.group_id, text: "", detail: null, values: [], names: [],
        href: r.gone ? null : hrefOf(r), unread: false, createdAt: r.created_at };
      lines.set(key, line);
    }
    line.ids.push(r.id);
    if (!r.read_at) line.unread = true;
    if (r.kind === "reaction") {
      const name = r.actor_name ?? "누군가";
      if (!line.names.includes(name)) line.names.push(name);
      if (r.value && !line.values.includes(r.value)) line.values.push(r.value);
      const target = r.gone ? "볼 수 없는 기록" : r.entry_id ? `[${r.entry_name ?? "지출"}]` : `${monthDay(r.day!)} 빵원 카드`;
      line.text = `${joinNames(line.names)}님이 내 ${target}에 반응했어요.`;
    } else {
      line.text = r.title ?? "";
      line.detail = r.body;
    }
  }
  return [...lines.values()].map(({ names, ...line }) => (void names, line));
}

const monthDay = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

function hrefOf(r: NotificationRow) {
  if (r.kind === "reaction" && r.entry_id && r.entry_date) return `/?date=${r.entry_date}&feed=mine&reaction=record-${r.entry_id}`;
  if (r.kind === "reaction" && r.day) return `/?date=${r.day}&feed=mine&reaction=bbangwon-${r.day}`;
  return r.url ?? "/";
}

/** "방금", "12분 전", "3시간 전", "어제", "5일 전", older: "11월 2일" (KST). */
export function timeAgo(iso: string, now = new Date()) {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`;
  const days = Math.floor(minutes / (60 * 24));
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return monthDay(new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString());
}
