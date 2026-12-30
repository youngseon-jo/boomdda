// 잔소리봇("거지..될거야?") 한마디. 순수 함수 (I/O 없음).
// 내 이번 달 지출을 보고 해당되는 상황들을 모은 뒤, 6시간 단위(KST 0·6·12·18시)로 하나를 고른다.
// 같은 6시간 안에서는 새로고침해도 같은 문구, 다음 6시간에 바뀐다.
import { addDays, fixedCostWord, isBbangwon, monthRange, todayKst, won } from "@/lib/ledger";

import { BOT_LINES, CATEGORY_NAGS } from "@/lib/bot-lines-data";

export { BOT_LINES, CATEGORY_NAGS };

type Key = keyof typeof BOT_LINES | `cat:${(typeof CATEGORY_NAGS)[number]["key"]}`;
export const PLEAD_NAGS = [
  " 이 영수증에도 사정이라는 게 있었겠죠? 한 줄 부탁드립니다.",
  " 결제는 하셨고, 이제 해명할 차례입니다.",
  " 할 말이 있다면 지금이 기회입니다.",
  " 영수증은 진술을 마쳤습니다. 이제 본인 차례예요.",
  " 지갑의 입장도 한 번 들어볼까요?",
  " 묵비권 행사 중이시면 기록 옆에 한 줄만 남겨 주세요.",
  " 이 소비의 만족도는 어땠어요?",
  " 혹시 특별한 이유가 있었나요?",
] as const;
/** 오늘 변동지출이 이 금액 이상이면 "큰 지출". */
export const BIG_TODAY = 30_000;
/** 이번 달 단일 지출이 이 금액 이상이어야 "최고 지출" 언급. */
export const BIG_ITEM = 20_000;

/** 6-hour slot in KST, e.g. "2026-12-03#2" (12:00–17:59). */
export function botSlot(now = new Date()) {
  const hour = new Date(now.getTime() + 9 * 3600_000).getUTCHours();
  return `${todayKst(now)}#${Math.floor(hour / 6)}`;
}

/** Stable pick: same slot + key → same item; the next slot → the next item. */
export function pick<T>(items: readonly T[], slot: string, key: string) {
  // One step per 6-hour slot, in list order: no repeat until the whole list has been shown.
  return pickAt(items, slotStep(slot), key);
}

function slotStep(slot: string) {
  const [day, part] = slot.split("#");
  return Math.floor(Date.parse(day) / 86_400_000) * 4 + Number(part);
}

function pickAt<T>(items: readonly T[], step: number, key: string) {
  let offset = 0;
  for (const c of key) offset = (offset * 31 + c.charCodeAt(0)) >>> 0;
  return items[(step + offset) % items.length];
}

type Spend = { date: string; name: string; counted_amount: number; is_fixed: boolean };

export type BotInput = {
  /** Any date in the month the home screen shows. */
  date: string;
  /** My entries in that month (trash excluded). */
  entries: Spend[];
  closed: Set<string>;
  rank: number;
  n: number;
  plead: boolean;
  slot: string;
};

const fill = (line: string, v: Record<string, string | number>) =>
  line.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

const careWords = /병원|의원|약국|약값|의료|진료|치료|검진|수술|치과|한의원|소아과|내과|정신과|응급|처방|물리치료|재활|간병|감기약|진통제/;
const petCareWords = /동물병원|동물약국|반려동물.*(?:진료|치료|약)|(?:강아지|고양이).*(?:병원|진료|치료|수술)/;
const essentialWords = /건보|건강보험|교통비|버스|지하철|기차|생필품|기저귀|육아|등록금|학비|급식|장례|부조|경조사|세금|공과금|장보기|식료품|생수|쌀|휴지|세제|위생용품|생리대|난방|전기요금|핫팩|안전|귀가|출근|출장|야근|장애|보호자|정산|환불|이체|선물|생일/;
const replacementWords = /(?:침대|매트리스|이불|베개|커버|가전|세탁기|냉장고|보일러|안경|휴대폰|노트북|신발).*(?:탔|타서|고장|망가|찢|깨졌|수리|교체|분실)|(?:고장|망가|찢어|파손|수리|교체|분실).*(?:침대|매트리스|이불|베개|커버|가전|세탁기|냉장고|보일러|안경|휴대폰|노트북|신발)/;
const hobbyWords = /뱅드림|밴드림|게임|가챠|굿즈|피규어|콘서트|팬미팅|앨범|인형|취미|프라모델/;
const mealWords = /치킨|피자|햄버거|떡볶이|마라탕|마라샹궈|족발|보쌈|짜장면|짬뽕|탕수육|초밥|국밥|포케|도시락|샌드위치|돈까스|돈가스|파스타|김밥|라면|닭도리탕|닭볶음탕|외식|점심|저녁|식사|밥값/;
const discretionaryWords = /치킨|피자|햄버거|디저트|케이크|아이스크림|옷|화장품|간식|야식|영화/;
const directNagCategories = new Set(["coffee", "drink"]);

function cleanName(name: string) {
  return name.normalize("NFKC").toLowerCase()
    .replace(/[ㅋㅎㅠㅜᄏ휴ᅮ]{2,}|씨발|시발|ㅅㅂ|존나|개빡|[!！?？]+/g, " ")
    .replace(/\s+/g, " ").trim();
}

function expenseLabel(name: string) {
  const clean = cleanName(name);
  return hobbyWords.exec(clean)?.[0] ?? mealWords.exec(clean)?.[0] ?? discretionaryWords.exec(clean)?.[0] ??
    CATEGORY_NAGS.flatMap((category) => category.words).find((word) => matches(clean, word)) ?? "";
}

function isEssential(name: string) {
  const clean = cleanName(name);
  return !!fixedCostWord(clean) || careWords.test(clean) || essentialWords.test(clean) || replacementWords.test(clean);
}

export function isNagEligible(name: string) {
  const clean = cleanName(name);
  return !isEssential(clean) && (hobbyWords.test(clean) || discretionaryWords.test(clean) ||
    CATEGORY_NAGS.some((category) => directNagCategories.has(category.key) && category.words.some((word) => matches(clean, word))));
}

/** All situations that apply right now, with their placeholder values. Spending situations first. */
export function botSituations({ date, entries, closed, rank, n, slot }: Omit<BotInput, "plead">): { key: Key; v: Record<string, string | number> }[] {
  const today = slot.slice(0, 10);
  const { from, to } = monthRange(date);
  const current = today >= from && today <= to;
  const variable = entries.filter((e) => !e.is_fixed && e.counted_amount > 0);
  const discretionary = variable.filter((e) => isNagEligible(e.name));
  const out: { key: Key; v: Record<string, string | number> }[] = [];
  const care = variable.filter((e) => careWords.test(cleanName(e.name)) && !petCareWords.test(cleanName(e.name)));
  const careDays = new Set(care.map((e) => e.date));
  const careKey: Key = careDays.size >= 3 ? "careRepeat" : "care";
  if (current && (careDays.has(today) || (careDays.size >= 3 && care.some((e) => e.date >= addDays(today, -7) && e.date <= today)))) {
    return [{ key: careKey, v: {} }];
  }
  const petCare = variable.filter((e) => petCareWords.test(cleanName(e.name)));
  if (current && petCare.some((e) => e.date === today)) return [{ key: "petCare", v: {} }];

  if (current) {
    const todaySpend = discretionary.filter((e) => e.date === today).reduce((s, e) => s + e.counted_amount, 0);
    const todayHasUnclassified = variable.some((e) => e.date === today && !isNagEligible(e.name));
    const before = discretionary.filter((e) => e.date < today);
    const daysBefore = before.length ? Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) : 0;
    const avg = daysBefore ? Math.round(before.reduce((s, e) => s + e.counted_amount, 0) / daysBefore) : 0;
    if (!todayHasUnclassified && todaySpend >= BIG_TODAY) out.push({ key: "bigToday", v: { amount: won(todaySpend) } });
    if (!todayHasUnclassified && before.length === variable.filter((e) => e.date < today).length && avg > 0 && todaySpend >= avg * 2) {
      out.push({ key: "overAvg", v: { amount: won(todaySpend), avg: won(avg), times: Math.floor(todaySpend / avg) } });
    }
    if (!variable.some((e) => e.date === today) && !closed.has(today)) out.push({ key: "quietToday", v: {} });
    const y = addDays(today, -1);
    if (!todayHasUnclassified && y >= from && closed.has(y) && isBbangwon(true, entries.filter((e) => e.date === y))) out.push({ key: "afterBbangwon", v: {} });
    const left = Math.round((Date.parse(to) - Date.parse(today)) / 86_400_000) + 1;
    if (left <= 3) out.push({ key: "monthEnd", v: { left } });
  }

  for (const cat of CATEGORY_NAGS) {
    const hits = variable.filter((e) => !isEssential(e.name) && cat.words.some((w) => matches(cleanName(e.name), w)));
    if (hits.length >= 3) {
      out.push({ key: `cat:${cat.key}`, v: { count: hits.length, amount: won(hits.reduce((s, e) => s + e.counted_amount, 0)) } });
    }
  }

  const counts = new Map<string, number>();
  for (const e of discretionary) {
    const name = expenseLabel(e.name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const [topName, topCount] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? ["", 0];
  if (topCount >= 3) out.push({ key: "repeat", v: { name: topName, count: topCount } });
  const biggest = [...discretionary].sort((a, b) => b.counted_amount - a.counted_amount)[0];
  if (biggest && biggest.counted_amount >= BIG_ITEM) out.push({ key: "biggest", v: { name: expenseLabel(biggest.name), amount: won(biggest.counted_amount) } });

  const hobbies = discretionary.filter((e) => hobbyWords.test(cleanName(e.name)));
  if (hobbies.length >= 3 || hobbies.some((e) => e.counted_amount >= BIG_ITEM)) {
    out.push({ key: "hobby", v: {} });
  }
  const meals = variable.filter((e) => !isEssential(e.name) && mealWords.test(cleanName(e.name)));
  if (meals.length >= 3) {
    out.push({ key: "meal", v: { count: meals.length } });
  }

  if (care.length) out.push({ key: careKey, v: {} });
  if (petCare.length) out.push({ key: "petCare", v: {} });
  if (variable.some((e) => replacementWords.test(cleanName(e.name)))) out.push({ key: "replacement", v: {} });
  if (variable.some((e) => !isNagEligible(e.name) && !careWords.test(cleanName(e.name)) && !replacementWords.test(cleanName(e.name)))) out.push({ key: "essential", v: {} });

  if (!out.length) {
    const key: Key = n <= 1 ? "solo" : rank === 1 ? "first" : rank === n ? "last" : rank === 2 ? "second" : "middle";
    out.push({ key, v: {} });
  }
  return out;
}

/** Latin keywords (cu, gs25) must stand alone; Korean ones match inside the name. */
function matches(name: string, word: string) {
  const n = name.toLowerCase();
  return /^[a-z0-9 ]+$/.test(word) ? new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(n) : n.includes(word);
}

/** Category lines escalate with this month's count: 3–4, 5–9, 10+. */
export const tierOf = (count: number) => (count >= 10 ? 2 : count >= 5 ? 1 : 0);

function linesFor(key: Key, v: Record<string, string | number>): readonly string[] {
  if (!key.startsWith("cat:")) return BOT_LINES[key as keyof typeof BOT_LINES];
  const cat = CATEGORY_NAGS.find((c) => `cat:${c.key}` === key)!;
  return cat.tiers[tierOf(Number(v.count))];
}

/** One line for the home bot: a situation picked per 6-hour slot, then a line of that situation. */
export function botLine(input: BotInput) {
  const situations = botSituations(input);
  const step = slotStep(input.slot);
  const situation = pickAt(situations, step, "situation");
  const line = fill(pickAt(linesFor(situation.key, situation.v), Math.floor(step / situations.length), situation.key), situation.v);
  const spendingNag = ["bigToday", "overAvg", "repeat", "biggest", "hobby", "cat:coffee", "cat:drink"].includes(situation.key);
  return input.plead && spendingNag ? line + pickAt(PLEAD_NAGS, step, "plea") : line;
}
