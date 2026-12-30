import { describe, expect, it } from "vitest";
import { BOT_LINES, CATEGORY_NAGS, PLEAD_NAGS, botLine, botSituations, botSlot, pick, tierOf } from "@/lib/bot-lines";

const e = (date: string, name: string, amount: number, is_fixed = false) => ({ date, name, counted_amount: amount, is_fixed });
const base = { date: "2026-12-10", entries: [] as ReturnType<typeof e>[], closed: new Set<string>(), rank: 1, n: 1, plead: false };
const keys = (input: Parameters<typeof botSituations>[0]) => botSituations(input).map((s) => s.key);

describe("botSlot", () => {
  it("changes every 6 hours in KST", () => {
    expect(botSlot(new Date("2026-12-09T14:59:00Z"))).toBe("2026-12-09#3"); // 23:59 KST
    expect(botSlot(new Date("2026-12-09T15:00:00Z"))).toBe("2026-12-10#0"); // 00:00 KST
    expect(botSlot(new Date("2026-12-09T21:00:00Z"))).toBe("2026-12-10#1"); // 06:00 KST
    expect(botSlot(new Date("2026-12-10T03:00:00Z"))).toBe("2026-12-10#2"); // 12:00 KST
  });
});

describe("botSituations (내 지출 보고 고르기)", () => {
  const slot = "2026-12-10#2";
  it("big spend today and over my daily average", () => {
    const entries = [e("2026-12-01", "커피", 4500), e("2026-12-10", "치킨", 32000)];
    expect(keys({ ...base, entries, slot })).toEqual(expect.arrayContaining(["bigToday", "overAvg", "biggest"]));
  });
  it("quiet today unless already closed; fixed costs ignored", () => {
    expect(keys({ ...base, entries: [e("2026-12-10", "월세", 500000, true)], slot })).toContain("quietToday");
    expect(keys({ ...base, closed: new Set(["2026-12-10"]), slot })).not.toContain("quietToday");
  });
  it("yesterday 빵원 and repeated convenience store visits", () => {
    const entries = [1, 2, 3].map((d) => e(`2026-12-0${d}`, "편의점", 3000));
    const found = keys({ ...base, entries, closed: new Set(["2026-12-09"]), slot });
    expect(found).toEqual(expect.arrayContaining(["afterBbangwon", "cat:convenience"]));
    expect(found).not.toContain("repeat");
  });
  it("month end only in the last 3 days", () => {
    expect(keys({ ...base, date: "2026-12-29", slot: "2026-12-29#0" })).toContain("monthEnd");
    expect(keys({ ...base, date: "2026-12-28", slot: "2026-12-28#0" })).not.toContain("monthEnd");
  });
  it("past month: no today-based lines; falls back to rank when nothing applies", () => {
    expect(keys({ ...base, date: "2026-11-15", slot })).toEqual(["solo"]);
    expect(keys({ ...base, date: "2026-11-15", rank: 8, n: 8, slot })).toEqual(["last"]);
    expect(keys({ ...base, date: "2026-11-15", rank: 2, n: 8, slot })).toEqual(["second"]);
  });
  it("uses care messages for medical spending and avoids plea nags", () => {
    const entries = [1, 2, 3, 4, 10].map((d) => e(`2026-12-${String(d).padStart(2, "0")}`, "병원", 40000));
    const input = { ...base, entries, rank: 5, n: 5, plead: true, slot };
    expect(keys(input)).toEqual(["careRepeat"]);
    expect(BOT_LINES.careRepeat).toContain(botLine(input));
    expect(PLEAD_NAGS.some((line) => botLine(input).endsWith(line))).toBe(false);
  });
  it("understands extra comments, repeated care and replacement contexts", () => {
    const entries = [
      e("2026-11-03", "뱅드림씨발ㅋㅋ", 50000),
      e("2026-11-04", "침대 커버가 탔어요", 40000),
      e("2026-11-05", "병원 가서 약 받음", 30000),
    ];
    const input = { ...base, date: "2026-11-15", entries, slot: "2026-12-10#2" };
    const situations = botSituations(input);
    expect(situations.map((s) => s.key)).toEqual(expect.arrayContaining(["hobby", "replacement", "care", "biggest"]));
    expect(situations.find((s) => s.key === "biggest")?.v.name).toBe("뱅드림");
    expect(situations.some((s) => JSON.stringify(s.v).includes("씨발"))).toBe(false);
  });
  it("rotates every message in a stable situation even when several situations apply", () => {
    const input = { ...base, date: "2026-11-15", entries: [e("2026-11-03", "뱅드림ㅋㅋ", 50000)] };
    const lines = Array.from({ length: 32 }, (_, i) => botLine({
      ...input, slot: `2026-12-${String(10 + Math.floor(i / 4)).padStart(2, "0")}#${i % 4}`,
    }));
    expect(new Set(lines).size).toBe(32);
  });
  it("treats necessary or unclear expenses neutrally", () => {
    const entries = ["월세", "약국 배달", "교통비", "정산"].map((name) => e("2026-12-10", name, 50000));
    expect(keys({ ...base, entries, slot })).toEqual(["care"]);
    expect(keys({ ...base, entries: entries.filter((entry) => entry.name !== "약국 배달"), slot })).toEqual(["essential"]);
  });
  it("does not assume insurance payments or pet treatment mean the user is sick", () => {
    const financial = ["건보", "건강보험", "보험료"].map((name) => e("2026-12-10", name, 50000));
    expect(keys({ ...base, entries: financial, slot })).toEqual(["essential"]);
    expect(keys({ ...base, entries: [e("2026-12-10", "동물병원", 50000)], slot })).toEqual(["petCare"]);
  });
});

describe("botLine", () => {
  const input = { ...base, entries: [e("2026-12-10", "치킨", 32000)], slot: "2026-12-10#2" };
  it("fills placeholders, stays the same within a slot", () => {
    const line = botLine(input);
    expect(line).not.toMatch(/\{\w+\}/);
    expect(botLine(input)).toBe(line);
  });
  it("appends the plea nag", () => {
    expect(PLEAD_NAGS.some((line) => botLine({ ...input, plead: true }).endsWith(line))).toBe(true);
  });
  it("big pools: 16+ per situation, 10 per category step, no duplicates", () => {
    for (const lines of Object.values(BOT_LINES)) expect(lines.length).toBeGreaterThanOrEqual(16);
    for (const cat of CATEGORY_NAGS) for (const tier of cat.tiers) expect(tier.length).toBeGreaterThanOrEqual(10);
    const all = [...Object.values(BOT_LINES).flat(), ...CATEGORY_NAGS.flatMap((c) => c.tiers.flat())];
    expect(new Set(all).size).toBe(all.length);
  });
  it("each line uses only the placeholders its situation fills", () => {
    const allowed: Record<string, string[]> = {
      bigToday: ["amount"], overAvg: ["amount", "avg", "times"], repeat: ["name", "count"], biggest: ["name", "amount"], monthEnd: ["left"], meal: ["count"],
    };
    const used = (line: string) => [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const [key, lines] of Object.entries(BOT_LINES)) for (const line of lines) expect(allowed[key] ?? []).toEqual(expect.arrayContaining(used(line)));
    for (const cat of CATEGORY_NAGS) for (const line of cat.tiers.flat()) expect(["count", "amount"]).toEqual(expect.arrayContaining(used(line)));
  });
  it("no repeat until the whole list is shown (one step per 6 hours)", () => {
    const lines = BOT_LINES.first;
    const slots = Array.from({ length: lines.length }, (_, i) => `2026-12-${String(10 + Math.floor(i / 4)).padStart(2, "0")}#${i % 4}`);
    expect(new Set(slots.map((s) => pick(lines, s, "first"))).size).toBe(lines.length);
  });
});

describe("category nags (분야별, 횟수 따라 세짐)", () => {
  const slot = "2026-11-20#1";
  const month = (names: string[]) => names.map((name, i) => e(`2026-11-${String(i + 1).padStart(2, "0")}`, name, 5000));
  it("matches by name keywords, 3+ times", () => {
    const s = botSituations({ ...base, date: "2026-11-15", entries: month(["스타벅스 강남", "메가커피", "카페 노티드"]), slot });
    expect(s.find((x) => x.key === "cat:coffee")?.v).toEqual({ count: 3, amount: "15,000원" });
    expect(botSituations({ ...base, date: "2026-11-15", entries: month(["스타벅스", "메가커피"]), slot }).some((x) => x.key === "cat:coffee")).toBe(false);
  });
  it("recognizes meal names without claiming they were delivered", () => {
    const input = { ...base, date: "2026-11-15", entries: month(["마라탕 또 먹음ㅋㅋ", "치킨", "떡볶이"]), slot };
    const found = botSituations(input);
    expect(found.find((x) => x.key === "meal")?.v).toEqual({ count: 3 });
    expect(found.some((x) => x.key === "cat:delivery")).toBe(false);
  });
  it("no false hits: 미술관, 알리오올리오, 'cut'", () => {
    const s = botSituations({ ...base, date: "2026-11-15", entries: month(["미술관", "미술관", "미술관", "알리오올리오", "알리오올리오", "알리오올리오", "cut", "cut", "cut"]), slot });
    expect(s.some((x) => String(x.key).startsWith("cat:"))).toBe(false);
  });
  it("CU as a word matches", () => {
    const s = botSituations({ ...base, date: "2026-11-15", entries: month(["CU 역삼점", "GS25", "편의점"]), slot });
    expect(s.some((x) => x.key === "cat:convenience")).toBe(true);
  });
  it("escalates: 3-4 sarcasm, 5-9 harder, 10+ gives up", () => {
    expect([3, 4, 5, 9, 10, 30].map(tierOf)).toEqual([0, 0, 1, 1, 2, 2]);
    for (const cat of CATEGORY_NAGS) expect(cat.tiers).toHaveLength(3);
  });
});
