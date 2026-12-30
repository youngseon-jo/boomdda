import { addMonths, isDate, monthRange } from "@/lib/ledger";

export const SEARCH_SCOPES = ["all", "mine", "friends", "person"] as const;
export type SearchScope = typeof SEARCH_SCOPES[number];
export const SEARCH_PERIODS = ["all", "month", "quarter", "year", "custom"] as const;
export type SearchPeriod = typeof SEARCH_PERIODS[number];
export const SEARCH_PAGE_SIZE = 50;

const first = (value: unknown) => typeof value === "string" ? value : "";
export function searchOptions(raw: Record<string, unknown>, today: string) {
  const scope = SEARCH_SCOPES.includes(raw.scope as SearchScope) ? raw.scope as SearchScope : "all";
  const period = SEARCH_PERIODS.includes(raw.period as SearchPeriod) ? raw.period as SearchPeriod : "all";
  const q = first(raw.q).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 100);
  const date = isDate(raw.date) ? raw.date : today;
  const from = isDate(raw.from) ? raw.from : monthRange(date).from;
  const to = isDate(raw.to) ? raw.to : today;
  const bounds = period === "month" ? monthRange(today)
    : period === "quarter" ? { from: addMonths(today, -3), to: today }
    : period === "year" ? { from: today.slice(0, 4) + "-01-01", to: today }
    : period === "custom" ? { from, to }
    : { from: "", to: today };
  const before = isDate(raw.before) ? raw.before : "";
  const valid = bounds.from <= bounds.to;
  return { q, scope, period, date, from, to, bounds: { from: bounds.from, to: bounds.to < today ? bounds.to : today }, before, valid, who: first(raw.who) };
}

/** Literal, case-insensitive substring matching; quote the PostgREST filter value. */
export function searchOr(query: string) {
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quoted = '"' + pattern.replace(/["\\]/g, character => "\\" + character) + '"';
  return `name.imatch.${quoted},plea.imatch.${quoted}`;
}

export function searchUserIds(scope: SearchScope, userId: string, memberIds: string[], who: string) {
  if (scope === "mine") return memberIds.includes(userId) ? [userId] : [];
  if (scope === "friends") return memberIds.filter(id => id !== userId);
  if (scope === "person") return who !== userId && memberIds.includes(who) ? [who] : [];
  return memberIds;
}

export function originalFeedPath(entry: { id: number; date: string; user_id: string }, userId: string) {
  const params = new URLSearchParams({ date: entry.date, feed: entry.user_id === userId ? "mine" : "friend", focus: `record-${entry.id}` });
  if (entry.user_id !== userId) params.set("who", entry.user_id);
  return `/?${params}#record-${entry.id}`;
}

export function searchPage<T extends { id: number; date: string }>(matches: T[], before: string, size = SEARCH_PAGE_SIZE) {
  const sorted = matches.filter(item => !before || item.date < before)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const lastDate = sorted[Math.min(size, sorted.length) - 1]?.date;
  const page = lastDate ? sorted.filter(item => item.date >= lastDate) : [];
  return { page, next: sorted.length > page.length ? lastDate : "" };
}