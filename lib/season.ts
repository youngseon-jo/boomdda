import { isBbangwon, monthRange, rankBoard } from "@/lib/ledger";

type Person = { userId: string; nickname: string; avatarUrl: string | null; profileColor?: string; total: number; midJoin: boolean; joinedOn?: string };
type Day = { user_id: string; date: string };
type DayEntry = Day & { counted_amount: number; canceled_at?: string | null; review_status?: string };

export type SeasonRow = Person & { rank: number; tied: boolean; bbangwon: number };
export type Season = { rows: SeasonRow[]; unfinished: (Person & { missingDates: string[] })[]; saver: SeasonRow[]; last: SeasonRow[]; bbangwonKing: SeasonRow[]; line: string };

// 잔소리봇 시즌 결과 한마디. 달마다 순서대로 하나씩.
export const SEASON_LINES = [
  "한 달 버티느라 고생했어요. 지갑이요.",
  "지난달은 지났고, 카드 명세서는 남았습니다.",
  "1등은 아껴서 1등, 꼴등은 써서 꼴등. 공평하죠.",
  "이번 달엔 순위표 맨 아래 말고 위에서 만나요.",
  "빵원 도장은 거짓말을 안 합니다.",
  "새 시즌 시작. 어제의 소비는 잊고, 오늘의 소비는 기록하세요.",
  "꼴등에게 박수를. 덕분에 다들 1등 같았어요.",
  "돈은 돌고 돈다는데, 왜 내 쪽으로는 안 돌까요.",
  "이번 달 목표: 지난달의 나보다 덜 쓰기.",
  "거지..될거야? 아직 안 늦었어요.",
];

/**
 * A finished month for one group: rank board plus three titles.
 * Titles need at least two members; the worst title needs two different ranks (all tied = no 꼴등).
 */
export function seasonResult(people: Person[], entries: DayEntry[], closes: { user_id: string; date: string }[], month: string, liveToday?: string): Season {
  const { from, to } = monthRange(`${month}-01`);
  const days = new Map<string, Set<string>>();
  for (const day of [...entries.filter((e) => !e.canceled_at && e.review_status !== "pending"), ...closes]) {
    if (day.date < from || day.date > to) continue;
    if (!days.has(day.user_id)) days.set(day.user_id, new Set());
    days.get(day.user_id)!.add(day.date);
  }
  const participants = people.filter((person) => !person.joinedOn || person.joinedOn <= to || days.has(person.userId));
  const startFor = (person: Person) => person.joinedOn && person.joinedOn > from && person.joinedOn <= to
    ? person.joinedOn : from;
  const unfinished = participants.flatMap((person) => {
    const missingDates: string[] = [];
    for (let day = Number(startFor(person).slice(8)); day <= Number(to.slice(8)); day++) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      if (liveToday && date >= liveToday) break;
      if (!days.get(person.userId)?.has(date)) missingDates.push(date);
    }
    return missingDates.length ? [{ ...person, missingDates }] : [];
  });
  const incomplete = new Set(unfinished.map((person) => person.userId));
  const ranked = liveToday ? participants : participants.filter((person) => !incomplete.has(person.userId));
  const byId = new Map(ranked.map((p) => [p.userId, p]));
  const rows = rankBoard(ranked.map(({ userId, total }) => ({ userId, total }))).map((r) => ({
    ...byId.get(r.userId)!, ...r,
    bbangwon: closes.filter((c) => c.user_id === r.userId && c.date >= startFor(byId.get(r.userId)!) && c.date <= to &&
      isBbangwon(true, entries.filter((e) => e.user_id === r.userId && e.date === c.date))).length,
  }));
  const ranks = new Set(rows.map((r) => r.rank));
  const most = Math.max(0, ...rows.map((r) => r.bbangwon));
  const group = rows.length > 1;
  return {
    rows,
    unfinished,
    saver: group ? rows.filter((r) => r.rank === 1) : [],
    last: group && ranks.size > 1 ? rows.filter((r) => r.rank === Math.max(...ranks)) : [],
    bbangwonKing: group && most > 0 ? rows.filter((r) => r.bbangwon === most) : [],
    line: liveToday ? "아직 시즌은 끝나지 않았어요. 오늘 기록도 잊지 마세요." : SEASON_LINES[Number(month.slice(5, 7)) % SEASON_LINES.length],
  };
}

/** The month before `today` as "YYYY-MM". */
export function lastMonth(today: string) {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function seasonMonth(raw: unknown, newest: string) {
  return typeof raw === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) && raw <= newest ? raw : newest;
}

/** Synthetic season for the development screen and image preview. */
export function previewSeason(month: string) {
  const { to } = monthRange(`${month}-01`);
  const members = [
    { userId: "preview-a", nickname: "하늘", total: 4500 },
    { userId: "preview-b", nickname: "나무", total: 8200 },
    { userId: "preview-c", nickname: "구름", total: 0 },
  ].map((member) => ({ ...member, avatarUrl: null, joinedOn: to, midJoin: false }));
  const entries = members.slice(0, 2).map((member) => ({
    user_id: member.userId, date: to, counted_amount: member.total,
  }));
  return seasonResult(members, entries, [], month);
}
