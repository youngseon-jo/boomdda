import { describe, expect, it } from "vitest";
import {
  addMonths,
  compactAmount,
  groupByPersonDay,
  pleaTargets,
  isBbangwon,
  isDate,
  totalWeekRange,
  weekSums,
  missingDays,
  monthGridDates,
  mustPlead,
  rankBoard,
  rankGaps,
  safePath,
  recordAfterRemoval,
  todayKst,
  verdict,
  weekDates,
} from "@/lib/ledger";

describe("dates", () => {
  it("week starts on Sunday", () => {
    expect(weekDates("2026-12-04")).toEqual([
      "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05",
    ]);
  });
  it("weekly totals run Monday to Sunday, unlike the Sunday-first display", () => {
    expect(totalWeekRange("2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // 일요일 → 그 주 월요일부터
    expect(totalWeekRange("2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-13" }); // 월요일
  });
  it("month grid covers full weeks", () => {
    const g = monthGridDates("2026-12-15");
    expect(g[0]).toBe("2026-11-29");
    expect(g.length % 7).toBe(0);
    expect(g.at(-1)).toBe("2027-01-02");
  });
  it("addMonths clamps to month end", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
  it("todayKst crosses midnight in KST", () => {
    expect(todayKst(new Date("2026-12-01T15:30:00Z"))).toBe("2026-12-02");
  });
  it("isDate rejects impossible dates", () => {
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-12-04")).toBe(true);
  });
});

describe("ranking", () => {
  const board = rankBoard([
    { userId: "a", total: 50000 },
    { userId: "b", total: 60000 },
    { userId: "c", total: 60000 },
    { userId: "me", total: 90000 },
  ]);
  it("shares ranks on ties and skips", () => {
    expect(board.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
    expect(board[1].tied).toBe(true);
  });
  it("gap is to the nearest distinct rank above, and to the leader", () => {
    const g = rankGaps(board, "me")!;
    expect(g.near.text).toBe("2등 대비 +30,000원");
    expect(g.lead).toBe("1등 대비 +40,000원");
  });
  it("leader compares with the next rank", () => {
    const g = rankGaps(board, "a")!;
    expect(g.near.text).toBe("2등보다 10,000원 절약");
    expect(g.lead).toBe("현재 1등");
  });
  it("solo user", () => {
    expect(rankGaps(rankBoard([{ userId: "me", total: 1000 }]), "me")!.near.text).toBe("혼자 경쟁 중");
  });
  it("plead rule", () => {
    expect(mustPlead(5, 8)).toBe(true);
    expect(mustPlead(4, 8)).toBe(false);
    expect(mustPlead(4, 7)).toBe(true);
    expect(mustPlead(1, 1)).toBe(false);
  });
});

describe("빵원 and verdict", () => {
  it("빵원 needs a close and no positive counted entry", () => {
    expect(isBbangwon(true, [])).toBe(true);
    expect(isBbangwon(false, [])).toBe(false);
    expect(isBbangwon(true, [{ counted_amount: 3000 }])).toBe(false);
    expect(isBbangwon(true, [{ counted_amount: 0 }])).toBe(true);
  });
  it("verdict rules", () => {
    expect(verdict(6, 0, true)?.text).toContain("빵원!");
    expect(verdict(3, 0, false)?.text).toBe("만장일치 인정.");
    expect(verdict(4, 3, false)?.text).toBe("이번만 봐드립니다.");
    expect(verdict(6, 1, false)?.text).toBe("다들 인정하는 분위기예요.");
    expect(verdict(2, 5, false)?.text).toBe("다들 고개를 젓고 있어요.");
    expect(verdict(0, 1, false)).toBeNull();
  });
});

describe("safePath", () => {
  it("keeps same-origin paths, rejects off-site tricks", () => {
    expect(safePath("/?date=2026-12-04&feed=mine", "/")).toBe("/?date=2026-12-04&feed=mine");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "/\tevil", "javascript:alert(1)", "/.//evil.com", "/a/..//evil.com", 42]) {
      expect(safePath(bad, "/fallback")).toBe("/fallback");
    }
  });

  it("preserves known record anchors through internal redirects", () => {
    expect(safePath("/?date=2026-12-04&feed=mine#record-24", "/")).toBe("/?date=2026-12-04&feed=mine#record-24");
    expect(safePath("//evil.com/#record-24", "/fallback")).toBe("/fallback");
  });
});

it("returns to a nearby row that survives deletion", () => {
  const rows = [
    { id: 1, installment_id: null },
    { id: 2, installment_id: 10 },
    { id: 3, installment_id: 10 },
    { id: 4, installment_id: null },
  ];
  expect(recordAfterRemoval(rows, 1, true)).toBe(4);
  expect(recordAfterRemoval(rows, 3, false)).toBe(3);
  expect(recordAfterRemoval(rows.slice(1, 3), 0, true)).toBeNull();
});

describe("formatting and grouping", () => {
  it("compact amounts", () => {
    expect(compactAmount(7500)).toBe("7,500");
    expect(compactAmount(18400)).toBe("1.8만");
    expect(compactAmount(150_000_000)).toBe("1.5억");
  });
  it("groups per person per day, newest first", () => {
    const g = groupByPersonDay([
      { user_id: "a", date: "2026-12-02" },
      { user_id: "a", date: "2026-12-04" },
      { user_id: "a", date: "2026-12-04" },
    ]);
    expect(g.map((x) => [x.date, x.items.length])).toEqual([["2026-12-04", 2], ["2026-12-02", 1]]);
  });
});

describe("missingDays", () => {
  it("asks about gaps after my first record, up to yesterday", () => {
    expect(missingDays("2026-12-03", ["2026-12-01", "2026-12-03"], [], "2026-12-03")).toEqual(["2026-12-02"]);
    expect(missingDays("2026-12-10", ["2026-12-03"], ["2026-12-05"], "2026-12-08")).toEqual(["2026-12-04", "2026-12-06", "2026-12-07"]);
  });
  it("nothing before the first record, nothing for today, nothing without records", () => {
    expect(missingDays("2026-12-05", ["2026-12-04"], [], "2026-12-05")).toEqual([]);
    expect(missingDays("2026-12-05", [], [], "2026-12-20")).toEqual([]);
  });
  it("past month runs to month end; other months' dates ignored", () => {
    expect(missingDays("2026-11-15", ["2026-11-28", "2026-12-01"], [], "2026-12-03")).toEqual(["2026-11-29", "2026-11-30"]);
  });
});

describe("pleaTargets", () => {
  const e = (id: number, user_id: string, date: string, counted_amount: number, extra: { is_fixed?: boolean; canceled_at?: string | null } = {}) =>
    ({ id, user_id, date, counted_amount, is_fixed: false, canceled_at: null, ...extra });

  it("picks the biggest variable spend per person per day", () => {
    const ids = pleaTargets([
      e(1, "a", "2026-12-01", 3000), e(2, "a", "2026-12-01", 9000), e(3, "a", "2026-12-01", 9000),
      e(4, "a", "2026-12-02", 500), e(5, "b", "2026-12-01", 7000),
    ]);
    expect([...ids].sort()).toEqual([2, 4, 5]);
  });

  it("skips fixed costs, canceled entries and refunds", () => {
    const ids = pleaTargets([
      e(1, "a", "2026-12-01", 50000, { is_fixed: true }), e(2, "a", "2026-12-01", 40000, { canceled_at: "2026-12-01T00:00:00Z" }),
      e(3, "a", "2026-12-01", -2000), e(4, "a", "2026-12-01", 1000),
    ]);
    expect([...ids]).toEqual([4]);
  });
});

describe("weekSums", () => {
  it("adds one Monday–Sunday week, keeping fixed costs out of the variable total", () => {
    const rows = [
      { date: "2026-11-29", counted_amount: 9_000, is_fixed: false }, // 지난주 일요일
      { date: "2026-11-30", counted_amount: 10_000, is_fixed: false }, // 월요일 (지난달)
      { date: "2026-12-03", counted_amount: 50_000, is_fixed: true },
      { date: "2026-12-06", counted_amount: -2_000, is_fixed: false }, // 환불
      { date: "2026-12-07", counted_amount: 7_000, is_fixed: false }, // 다음 주
    ];
    expect(weekSums(rows, "2026-11-30")).toEqual({ total: 58_000, variable: 8_000 });
    expect(weekSums([], "2026-11-30")).toEqual({ total: 0, variable: 0 });
  });
});

it("spots names that look like fixed costs", async () => {
  const { fixedCostWord } = await import("../lib/ledger");
  expect(fixedCostWord("12월 월세")).toBe("월세");
  expect(fixedCostWord("자동차보험")).toBe("보험");
  expect(fixedCostWord("핸드폰 요금")).toBe("핸드폰 요금");
  expect(fixedCostWord("넷플릭스 구독")).toBeNull();
  expect(fixedCostWord("편의점")).toBeNull();
  expect(fixedCostWord("전기자전거")).toBeNull();
});
