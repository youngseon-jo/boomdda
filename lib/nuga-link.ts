// 누가먹었어에서 주소의 # 뒤로 넘겨받는 요청. 밖에서 온 값이므로 모두 검사한다.
import { isDate, won } from "./ledger";

/** 로그인하는 동안 요청(# 뒤)을 이 탭에 잠시 두는 곳. */
export const NUGA_PENDING = "nuga-pending";

export type NugaItem = { item: string; entry: number | null; original: number | null; share: number; name: string; date: string; rename?: string };
export type NugaRequest = { state: string; back: string } & (
  | { type: "import"; date?: string }
  | { type: "group" }
  | { type: "apply"; key: string; items: NugaItem[]; keep: string[] }
  | { type: "revert"; key: string; keep: string[] }
);
export type NugaPreview = {
  links: { item: string; gathering: string; entry_id: number; original_amount: number | null; applied_amount: number; original_name: string | null; applied_name: string | null }[];
  entries: { id: number; name: string; amount: number; date: string }[];
};

export function encodeNuga(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 누가먹었어의 지출 이름 모양: 20자까지, 앞뒤 공백 없이. 잘린 이모지 반쪽은 버린다. */
export const nugaName = (name: string) => name.trim().slice(0, 20).replace(/[\uD800-\uDBFF]$/, "").trim();

const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const whole = (v: unknown, min: number) => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= 999_999_999;

/** 돌아갈 주소는 설정한 누가먹었어 주소만 받는다. 이상하면 null. */
export function parseNugaRequest(hash: string, origin: string): NugaRequest | null {
  try {
    if (!origin || hash.length > 60_000) return null;
    const binary = atob(hash.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/"));
    const v = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (!text(v.state, 64) || !text(v.back, 300)) return null;
    const back = new URL(v.back);
    if (back.origin !== new URL(origin).origin || back.hash) return null;
    const base = { state: v.state as string, back: back.href };
    if (v.type === "import") return { ...base, type: "import", ...(isDate(v.date) ? { date: v.date } : {}) };
    if (v.type === "group") return { ...base, type: "group" };
    const keep = v.keep;
    if (!text(v.key, 40) || !Array.isArray(keep) || keep.length > 200 || !keep.every((k) => text(k, 30))) return null;
    if (v.type === "revert") return { ...base, type: "revert", key: v.key, keep };
    if (v.type !== "apply" || !Array.isArray(v.items) || v.items.length > 200) return null;
    const items: NugaItem[] = v.items.map(({ item, entry, original, share, name, date, rename }: NugaItem) => ({ item, entry, original, share, name, date, ...(rename === undefined ? {} : { rename }) }));
    const ok = items.every((i) => text(i.item, 30) && text(i.name, 50) && isDate(i.date) && whole(i.share, 0)
      && (i.rename === undefined || (text(i.rename, 20) && i.rename === nugaName(i.rename)))
      && (i.entry === null ? i.original === null : whole(i.entry, 1) && whole(i.original, 1)));
    // 미리보기는 keep으로 연결을 찾는다. keep에 없거나 두 번 든 지출은 보여 주는 내용과 바뀌는 내용이 달라질 수 있다.
    const once = (list: unknown[]) => new Set(list).size === list.length;
    const listed = items.every((i) => keep.includes(i.item)) && once(items.map((i) => i.item))
      && once(items.flatMap((i) => (i.entry === null ? [] : [i.entry])));
    return ok && listed ? { ...base, type: "apply", key: v.key, items, keep } : null;
  } catch {
    return null;
  }
}

type Link = NugaPreview["links"][number];

/** 반영한 뒤의 이름. DB 함수 nuga_apply의 이름 규칙과 같아야 한다. */
function nextName(i: NugaItem, now: string, l?: Link): string {
  if (!l) return i.rename ?? now;
  const applied = l.applied_name;
  const want = l.original_amount !== null ? i.rename : applied === null ? undefined : i.name.trim();
  if (want !== undefined) return want === applied ? now : want;
  return now === applied ? l.original_name ?? now : now;
}
const renamed = (now: string, next: string) => (now === next ? now : `${now} → ${next}`);

/** 확인 화면에 보여 줄 줄. 기존 기록의 이름과 날짜는 요청이 아니라 붐따 기록에서 가져온다. missing이면 저장을 막는다. */
export function nugaLines(request: Extract<NugaRequest, { type: "apply" | "revert" }>, preview: NugaPreview) {
  const entry = new Map(preview.entries.map((e) => [e.id, e]));
  const link = new Map(preview.links.map((l) => [l.item, l]));
  const lines: { key: string; name: string; text: string; date: string }[] = [];
  let missing = false;
  for (const i of request.type === "apply" ? request.items : []) {
    const l = link.get(i.item);
    const id = l?.entry_id ?? i.entry;
    const after = i.share === 0 ? "휴지통" : won(i.share);
    if (id === null) {
      if (i.share > 0) lines.push({ key: i.item, name: i.name, date: i.date, text: `새 기록 ${after}` });
      continue;
    }
    const e = entry.get(id);
    if (!e) { missing = true; continue; }
    const now = l ? l.applied_amount : e.amount;
    const name = renamed(e.name, nextName(i, e.name, l));
    if (now !== i.share) lines.push({ key: i.item, name, date: e.date, text: `${now === 0 ? "휴지통" : won(now)} → ${after}` });
    else if (name !== e.name) lines.push({ key: i.item, name, date: e.date, text: "이름만 바꿔요" });
  }
  for (const l of preview.links) {
    // 반영할 때는 모임에서 지운 지출만 되돌린다.
    if (request.type === "apply" && (l.gathering !== request.key || request.keep.includes(l.item))) continue;
    const e = entry.get(l.entry_id);
    if (!e) { missing = true; continue; }
    lines.push({
      key: l.item, date: e.date,
      name: l.original_amount !== null && e.name === l.applied_name ? renamed(e.name, l.original_name ?? e.name) : e.name,
      text: l.original_amount === null ? "추가했던 기록을 휴지통으로" : `${l.applied_amount === 0 ? "휴지통" : won(l.applied_amount)} → ${won(l.original_amount)}`,
    });
  }
  return { lines, missing };
}

type GroupRow = { id: string; name: string };
type MemberRow = { group_id: string; user_id: string; nickname: string | null };
/** 가져갈 수 있는 그룹과 화면에 보이는 이름. 나 혼자인 그룹은 뺀다. 그룹 닉네임이 비어 있으면 기본 닉네임을 쓴다(group_month_totals와 같다). */
export function nugaGroupList(groups: GroupRow[], members: MemberRow[], profiles: { id: string; nickname: string }[], userId: string) {
  const base = new Map(profiles.map((p) => [p.id, p.nickname]));
  return groups.map(({ id, name }) => {
    const mine = members.filter((m) => m.group_id === id);
    const names = (list: MemberRow[]) => list.map((m) => m.nickname ?? base.get(m.user_id) ?? "이름 없음");
    return { id, name, me: names(mine.filter((m) => m.user_id === userId))[0] ?? "", members: names(mine.filter((m) => m.user_id !== userId)) };
  }).filter((g) => g.me && g.members.length > 0);
}

/** 고르기 화면의 날짜 순서: 모임 날이 맨 위, 나머지는 최근 날짜부터. */
export const pickDays = (dates: string[], meeting?: string) =>
  [...new Set(dates)].sort((a, b) => Number(b === meeting) - Number(a === meeting) || (a < b ? 1 : -1));

/** DB 함수의 오류를 사용자에게 보여 줄 말로 바꾼다. */
export function nugaError(message: string): string {
  const [, code, name = ""] = /nuga: (changed|linked|mismatch|stale) ?(.*)/.exec(message) ?? [];
  if (code === "changed") return `‘${name}’ 기록이 그사이 바뀌어서 아무것도 고치지 않았어요. 붐따에서 확인해 주세요.`;
  if (code === "stale") return `‘${name}’ 기록이 그사이 바뀌어서 아무것도 고치지 않았어요. 바뀔 내용을 다시 확인해 주세요.`;
  if (code === "linked") return `‘${name}’ 기록은 이미 다른 정산에 연결돼 있어요.`;
  if (code === "mismatch") return `‘${name}’ 지출의 결제한 사람이나 금액이 바뀌었어요. 먼저 '원래대로' 되돌려 주세요.`;
  return "반영하지 못했어요. 아무것도 바뀌지 않았어요. 잠시 뒤 다시 해 주세요.";
}
