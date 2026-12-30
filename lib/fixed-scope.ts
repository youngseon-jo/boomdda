// 고정비로 바꿀(또는 뺄) 때 같은 이름 기록 중 어디까지 함께 바꿀지.
export const FIXED_SCOPES = ["entry", "month", "after", "all"] as const;
export type FixedScope = (typeof FIXED_SCOPES)[number];

export function parseFixedScope(value: unknown): FixedScope {
  return FIXED_SCOPES.includes(value as FixedScope) ? (value as FixedScope) : "entry";
}

/** Dates of same-name records the scope reaches (null bound = open, "all" = every month). null = only the record itself. */
export function fixedScopeRange(scope: FixedScope, day: string): { from: string | null; to: string | null } | null {
  if (scope === "entry") return null;
  if (scope === "all") return { from: null, to: null };
  if (scope === "after") return { from: day, to: null };
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${day.slice(0, 7)}-01`, to: `${day.slice(0, 7)}-${String(last).padStart(2, "0")}` };
}

/** Scopes that also reach future records keep the name in the auto-fixed list. */
export const scopeReachesFuture = (scope: FixedScope) => scope === "after" || scope === "all";
