import { describe, expect, it } from "vitest";
import { addMissingDays, missingDayRanges, parsePastedLedger } from "../lib/pasted-ledger";

describe("parsePastedLedger", () => {
  it("fills empty days only between the first and last date, never today or later", () => {
    const parsed = parsePastedLedger("2026-02-26\t커피\t100\n2026-03-02\t점심\t500", "2026-04-04");
    const result = addMissingDays(parsed, "2026-04-04");
    expect(result.rows.filter((row) => row.inferred).map((row) => row.date)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    expect(result.rows.filter((row) => !row.inferred).map((row) => row.line)).toEqual([1, 2]);
    const late = addMissingDays(parsePastedLedger("2026-04-01\t커피\t100\n2026-04-06\t점심\t500", "2026-04-04"), "2026-04-04");
    expect(late.rows.filter((row) => row.inferred).map((row) => row.date)).toEqual(["2026-04-02", "2026-04-03"]);
  });
  it("fills six empty days automatically and waits for confirmation for seven or more", () => {
    const today = "2026-04-04";
    const parsed = parsePastedLedger("2026-01-01\t커피\t100\n2026-01-08\t점심\t500\n2026-01-16\t빵\t200\n2026-03-17\t밥\t300", today);
    expect(missingDayRanges(parsed, today)).toEqual([
      { from: "2026-01-02", to: "2026-01-07", days: 6, requiresConfirmation: false },
      { from: "2026-01-09", to: "2026-01-15", days: 7, requiresConfirmation: true },
      { from: "2026-01-17", to: "2026-03-16", days: 59, requiresConfirmation: true },
    ]);
    const dates = (confirmed: string[]) => addMissingDays(parsed, today, confirmed).rows.filter((row) => row.inferred).map((row) => row.date);
    expect(dates([])).toHaveLength(6);
    expect(dates(["2026-01-09", "2026-03-01"])).toHaveLength(13);
    expect(dates(["2026-01-09"]).at(-1)).toBe("2026-01-15");
    expect(dates(["2026-01-17"]).at(-1)).toBe("2026-03-16");
  });
  it("uses each spreadsheet row's date and preserves names, amounts and duplicate rows", () => {
    const parsed = parsePastedLedger(
      ["날짜\t내역\t금액", "2026-05-01\t예시 항목 2개\t 1,234,567 ", "2026-05-02\t환불\t-800원",
        "2026-05-02\t환불\t-800원", "2026-05-03\t빵원\t0", "2026-05-32\t잘못된 날짜\t100"].join("\r\n"),
      "2026-11-01",
    );
    expect(parsed.rows.map(({ date, raw, amount }) => [date, raw, amount])).toEqual([
      ["2026-05-01", "예시 항목 2개", 1234567], ["2026-05-02", "환불", -800],
      ["2026-05-02", "환불", -800], ["2026-05-03", "빵원", 0],
    ]);
    expect(parsed.unread).toEqual([6]);
  });
  it("reads Discord entries, refunds and zero-spend closures without totals", () => {
    const parsed = parsePastedLedger(
      "11월 19일 ㅣ 월별 순지출 20,000원\r\n- 예시운동 10,500원 · 기록번호 1\r\n• 환불 -500\r\n일별 순지출 10,000원\r\n11월 20일 | 10000\r\n- 빵원 기록 0원",
      "2026-12-01",
    );
    expect(parsed.rows.map(({ date, amount }) => [date, amount])).toEqual([
      ["2026-11-19", 10500], ["2026-11-19", -500], ["2026-11-20", 0],
    ]);
    expect(parsed.unread).toEqual([]);
  });

  it("puts a header without a year on the latest such date not after the base day", () => {
    const parsed = parsePastedLedger("12월 30일 | 3,000\n• 커피 3,000\n1월 2일 | 5,000\n• 점심 5,000\n2025년 12월 31일\n• 택시 1,000", "2026-01-03");
    expect(parsed.rows.map(({ date }) => date)).toEqual(["2025-12-30", "2026-01-02", "2025-12-31"]);
    expect(parsePastedLedger("1월 3일\n• 빵 100", "2026-01-03").rows[0].date).toBe("2026-01-03");
  });

  it("reports unread rows and keeps identical lines distinct", () => {
    const parsed = parsePastedLedger("- 커피 4,500\n- 커피 4,500\n- 테스트 0원\n카드 알림", "2026-12-01");
    expect(parsed.rows.map(({ line }) => line)).toEqual([1, 2]);
    expect(parsed.unread).toEqual([3, 4]);
  });

  it.each(["**10월 28일 | 8,000**", "**10월 28일** | 8,000"])(
    "uses the date from a bold Discord header (%s)",
    (header) => {
      const parsed = parsePastedLedger(
        [header, "일 지출 | 8,000", "```", "• 간식 3,000 ", "• 점심 5,000", "```"].join("\n"),
        "2026-12-01",
      );
      expect(parsed.rows.map(({ date, amount }) => [date, amount])).toEqual([
        ["2026-10-28", 3000], ["2026-10-28", 5000],
      ]);
      expect(parsed.unread).toEqual([]);
    },
  );
});

it("reads date, name and amount separated by spaces", () => {
  const input = "2026-12-11 예시간식 2000\n2026-12-11 예시가게(+선물용) 30,000원\n\n2026-12-13 예시식당   25000\n2026-12-14 1/4예시 추가 4000\n2026-02-30 잘못된날 100";
  expect(parsePastedLedger(input, "2026-12-16")).toEqual({
    rows: [
      { line: 1, date: "2026-12-11", raw: "예시간식", amount: 2000 },
      { line: 2, date: "2026-12-11", raw: "예시가게(+선물용)", amount: 30000 },
      { line: 4, date: "2026-12-13", raw: "예시식당", amount: 25000 },
      { line: 5, date: "2026-12-14", raw: "1/4예시 추가", amount: 4000 },
    ],
    unread: [6],
  });
});

it("reads a bare date line followed by items without bullets", () => {
  const input = "2026-12-11\n예시간식 2000\n예시가게 (+선물용) 30000\n\n2026-12-12 \n예시문화 35000\n2026-12-13 예시식당 25000\n12월 14일\n예시 1000";
  expect(parsePastedLedger(input, "2026-12-16")).toEqual({
    rows: [
      { line: 2, date: "2026-12-11", raw: "예시간식", amount: 2000 },
      { line: 3, date: "2026-12-11", raw: "예시가게 (+선물용)", amount: 30000 },
      { line: 6, date: "2026-12-12", raw: "예시문화", amount: 35000 },
      { line: 7, date: "2026-12-13", raw: "예시식당", amount: 25000 },
    ],
    unread: [9],
  });
});
