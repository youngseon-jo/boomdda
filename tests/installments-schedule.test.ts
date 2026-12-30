import { describe, expect, it } from "vitest";
import { installmentSchedule, installmentTag } from "@/lib/installments";

describe("installmentSchedule", () => {
  it("1st on the paid date, the rest on the 1st of following months (Jan 31 case)", () => {
    const rows = installmentSchedule("2026-01-31", 60_000, 6, "monthly");
    expect(rows.map((r) => r.date)).toEqual(["2026-01-31", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01"]);
  });
  it("crosses the year", () => {
    expect(installmentSchedule("2026-12-15", 30_000, 3, "monthly").map((r) => r.date)).toEqual(["2026-12-15", "2027-01-01", "2027-02-01"]);
  });
  it("remainder goes to the first month; sum equals total", () => {
    const rows = installmentSchedule("2026-12-03", 100_000, 3, "monthly");
    expect(rows.map((r) => r.amount)).toEqual([33_334, 33_333, 33_333]);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(100_000);
  });
  it("lump: whole total counted in the paid month, later rows count 0", () => {
    const rows = installmentSchedule("2026-12-03", 90_000, 3, "lump");
    expect(rows.map((r) => r.counted)).toEqual([90_000, 0, 0]);
    expect(rows.map((r) => r.amount)).toEqual([30_000, 30_000, 30_000]);
  });
  it("rejects bad input", () => {
    expect(installmentSchedule("2026-12-03", 90_000, 1, "monthly")).toEqual([]);
    expect(installmentSchedule("2026-12-03", 90_000, 25, "monthly")).toEqual([]);
    expect(installmentSchedule("2026-12-03", 5, 6, "monthly")).toEqual([]);
    expect(installmentSchedule("2026-02-30", 90_000, 3, "monthly")).toEqual([]);
  });
  it("tag", () => {
    expect(installmentTag(3, 6, "monthly")).toBe("할부 3/6 · 매달");
    expect(installmentTag(1, 6, "lump")).toBe("할부 1/6 · 일시 반영");
  });
});
