// Pure ledger rules shared by pages (no I/O). Dates are KST calendar days as "YYYY-MM-DD".

export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** Same-origin path for redirects/links; anything else (//host, /\host, schemes, control chars) → fallback. */
export function safePath(raw: unknown, fallback: string) {
  if (typeof raw !== "string" || !raw.startsWith("/") || /[\\\s\u0000-\u001f]/.test(raw)) return fallback;
  try {
    const u = new URL(raw, "http://local.invalid");
    const recordAnchor = /^#(?:record-\d+|spending-feed|fixed-records)$/.test(u.hash) ? u.hash : "";
    const out = u.pathname + u.search + recordAnchor;
    // Normalization can turn "/.//host" into "//host" (protocol-relative): re-check the output.
    return u.origin === "http://local.invalid" && !out.startsWith("//") && !out.startsWith("/\\") ? out : fallback;
  } catch {
    return fallback;
  }
}

/** Prefer the following visible row, or the preceding row at the end of the list. */
export function recordAfterRemoval<T extends { id: number; installment_id: number | null }>(
  rows: T[], index: number, allInstallments: boolean,
) {
  const target = rows[index];
  const remains = (row: T) => !allInstallments || !target.installment_id || row.installment_id !== target.installment_id;
  for (let i = index + 1; i < rows.length; i++) {
    if (remains(rows[i])) return rows[i].id;
  }
  for (let i = index - 1; i >= 0; i--) {
    if (remains(rows[i])) return rows[i].id;
  }
  return null;
}

/** 1.8만 / 7,500 / 1.2억 — fits a calendar cell. */
export function compactAmount(n: number) {
  if (n < 10000) return n.toLocaleString("ko-KR");
  const unit = n >= 100_000_000 ? 100_000_000 : 10_000;
  return `${(Math.round((n / unit) * 10) / 10).toLocaleString("ko-KR")}${unit === 100_000_000 ? "억" : "만"}`;
}

// ---------- dates ----------
const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const isDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;

/** Today in KST. */
export function todayKst(now = new Date()) {
  const k = new Date(now.getTime() + 9 * 3600_000);
  return ymd(k.getUTCFullYear(), k.getUTCMonth() + 1, k.getUTCDate());
}

export function addDays(date: string, n: number) {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Same day in another month, clamped to month end. */
export function addMonths(date: string, n: number) {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const ny = t.getUTCFullYear();
  const nm = t.getUTCMonth() + 1;
  return ymd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** 0 = Sunday … 6 = Saturday (weeks start on Sunday). */
export const weekdayIndex = (date: string) => {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function monthRange(date: string) {
  const [y, m] = parts(date);
  return { from: ymd(y, m, 1), to: ymd(y, m, daysInMonth(y, m)) };
}

/** Weekly totals run Monday–Sunday (calendar display is Sunday-first: see weekDates). */
export function totalWeekRange(date: string) {
  const from = addDays(date, -((weekdayIndex(date) + 6) % 7));
  return { from, to: addDays(from, 6) };
}

/** One Monday–Sunday week's totals: all spending (fixed included) and variable (fixed excluded). */
export function weekSums(rows: { date: string; counted_amount: number; is_fixed: boolean }[], weekStart: string) {
  const end = addDays(weekStart, 6);
  let total = 0;
  let variable = 0;
  for (const r of rows) {
    if (r.date < weekStart || r.date > end) continue;
    total += r.counted_amount;
    if (!r.is_fixed) variable += r.counted_amount;
  }
  return { total, variable };
}

/** Sunday-first week containing `date` (display only; totals use totalWeekRange). */
export function weekDates(date: string) {
  const start = addDays(date, -weekdayIndex(date));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Sunday-first full weeks covering the month of `date` (includes outside days). */
export function monthGridDates(date: string) {
  const { from, to } = monthRange(date);
  const start = addDays(from, -weekdayIndex(from));
  const end = addDays(to, 6 - weekdayIndex(to));
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---------- ranking ----------
export type Total = { userId: string; total: number };
export type Ranked = Total & { rank: number; tied: boolean };

/** Ascending spend; equal totals share a rank and skip the next (1, 1, 3). */
export function rankBoard(totals: Total[]): Ranked[] {
  const sorted = [...totals].sort((a, b) => a.total - b.total || a.userId.localeCompare(b.userId));
  const ranked = sorted.map((t, i) => ({ ...t, rank: i + 1, tied: false }));
  for (let i = 1; i < ranked.length; i++) {
    if (ranked[i].total === ranked[i - 1].total) ranked[i].rank = ranked[i - 1].rank;
  }
  for (const r of ranked) r.tied = ranked.filter((x) => x.rank === r.rank).length > 1;
  return ranked;
}

export const rankLabel = (r: Ranked) => `${r.tied ? "공동 " : ""}${r.rank}등`;

/** Gap to the nearest distinct rank above (or below for the leader), and to the leader. */
export function rankGaps(board: Ranked[], meId: string) {
  const me = board.find((r) => r.userId === meId);
  if (!me) return null;
  const ahead = board.filter((r) => r.total < me.total).at(-1);
  const behind = board.find((r) => r.total > me.total);
  const leader = board[0];
  const near = ahead
    ? { label: "바로 앞 순위", text: `${ahead.rank}등 대비 +${won(me.total - ahead.total)}` }
    : behind
      ? { label: "다음 순위", text: `${behind.rank}등보다 ${won(behind.total - me.total)} 절약` }
      : { label: "다음 순위", text: board.length > 1 ? "모두 같은 금액" : "혼자 경쟁 중" };
  const lead = me.rank === 1 ? (me.tied ? "현재 공동 1등" : "현재 1등") : `1등 대비 +${won(me.total - leader.total)}`;
  return { me, near, lead };
}

/** Bottom half (rank > floor(n/2)) gets nagged to plead; never forced. */
export const mustPlead = (rank: number, n: number) => n > 1 && rank > Math.floor(n / 2);

// ---------- 빵원 / verdict ----------
export type EntryLike = { date: string; counted_amount: number; is_fixed: boolean };

/** Closed day with no entry whose counted amount is positive (pending included; canceled/trashed are already 0). */
export const isBbangwon = (closed: boolean, dayEntries: Pick<EntryLike, "counted_amount">[]) =>
  closed && !dayEntries.some((e) => e.counted_amount > 0);

/** Day spend shown on calendar/cards: variable, counted. */
export const daySpend = (entries: EntryLike[], date: string) =>
  entries.filter((e) => e.date === date && !e.is_fixed).reduce((s, e) => s + e.counted_amount, 0);

export function verdict(up: number, down: number, bbangwon: boolean) {
  if (bbangwon) return { text: "빵원! 오늘은 한 푼도 안 썼어요.", praise: true };
  if (down === 0 && up >= 3) return { text: "만장일치 인정.", praise: true };
  if (down > 0 && up > down) {
    return up - down <= 2 ? { text: "이번만 봐드립니다.", praise: false } : { text: "다들 인정하는 분위기예요.", praise: true };
  }
  if (down >= 3 && down > up) return { text: "다들 고개를 젓고 있어요.", praise: false };
  return null;
}

/** Group feed items into one card per person per day, newest day first. */
export function groupByPersonDay<T extends { user_id: string; date: string; display_order?: number | null }>(items: T[]) {
  const map = new Map<string, { userId: string; date: string; items: T[] }>();
  for (const it of items) {
    const key = `${it.user_id}|${it.date}`;
    if (!map.has(key)) map.set(key, { userId: it.user_id, date: it.date, items: [] });
    map.get(key)!.items.push(it);
  }
  for (const group of map.values()) group.items.sort((a, b) => (a.display_order ?? -1) - (b.display_order ?? -1));
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * 변명하기 대상: 사람·날짜별로 가장 크게 쓴 항목 하나 (취소·고정비·0원 이하 제외, 같으면 먼저 온 것).
 * 이 항목에 변명이 없으면 피드에서 강조한다. 모든 내 항목은 관리 메뉴에서 변명을 쓰거나 수정할 수 있다.
 */
export function pleaTargets<T extends { id: number; user_id: string; date: string; counted_amount: number; is_fixed: boolean; canceled_at: string | null }>(items: T[]) {
  const top = new Map<string, T>();
  for (const it of items) {
    if (it.canceled_at || it.is_fixed || it.counted_amount <= 0) continue;
    const key = `${it.user_id}|${it.date}`;
    const cur = top.get(key);
    if (!cur || it.counted_amount > cur.counted_amount) top.set(key, it);
  }
  return new Set([...top.values()].map((it) => it.id));
}

/**
 * Days to ask "진짜 0원?": from my first record (entry or close) in the month of `date`
 * through yesterday, with neither an entry nor a close. Never auto-counted as 빵원.
 */
export function missingDays(date: string, recordDates: Iterable<string>, closed: Iterable<string>, today: string) {
  const { from, to } = monthRange(date);
  const done = new Set([...recordDates, ...closed].filter((d) => d >= from && d <= to));
  if (!done.size) return [];
  const last = addDays(today, -1) < to ? addDays(today, -1) : to;
  const out: string[] = [];
  for (let d = [...done].sort()[0]; d <= last; d = addDays(d, 1)) if (!done.has(d)) out.push(d);
  return out;
}

/**
 * Last month's fixed costs that are due by today but not registered yet this month.
 * The same day this month (clamped to the month's last day); latest record wins per name.
 */
export function dueFixedCosts<T extends { date: string; name: string; amount: number }>(lastMonth: T[], thisMonthNames: Set<string>, today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const latest = new Map<string, T>();
  for (const entry of lastMonth) if (!latest.has(entry.name) || latest.get(entry.name)!.date < entry.date) latest.set(entry.name, entry);
  return [...latest.values()]
    .map((entry) => ({ ...entry, date: ymd(y, m, Math.min(Number(entry.date.slice(8)), lastDay)) }))
    .filter((entry) => !thisMonthNames.has(entry.name) && Number(entry.date.slice(8)) <= d)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Word in an entry name that usually means a fixed cost (rent, insurance, phone bill…; not OTT subscriptions: you can stop those), for a "고정비인가요?" hint. */
export function fixedCostWord(name: string) {
  return /월세|관리비|보험|통신비|(?:휴대폰|핸드폰)\s*요금|인터넷|공과금|(?:전기|가스|수도)\s*요금|대출|이자/
    .exec(name)?.[0] ?? null;
}
