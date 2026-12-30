import { describe, expect, it } from "vitest";
import { installmentNameKey, installmentPeriod, matchInstallmentRecords, similarInstallmentName } from "@/lib/installment-convert";

describe("installment conversion matching", () => {
  it("ignores round markers and the word 할부", () => {
    expect(installmentNameKey("예시 노트북 할부 (3/10)")).toBe("예시노트북");
    expect(installmentNameKey("예시노트북 3회차")).toBe("예시노트북");
    expect(similarInstallmentName("예시 노트북 할부 1/10", "예시노트북 2/10")).toBe(true);
    expect(similarInstallmentName("예시 노트북", "예시 노트북 케이스")).toBe(true);
    expect(similarInstallmentName("예시 노트북", "예시 커피")).toBe(false);
    expect(similarInstallmentName("할부", "할부 2/3")).toBe(false);
  });

  it("covers the months of every round", () => {
    expect(installmentPeriod("2026-01-31", 3)).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(installmentPeriod("2026-11-15", 4)).toEqual({ from: "2026-11-01", to: "2027-02-28" });
  });

  it("keeps similar names checked, same amounts unchecked, and drops records outside the period", () => {
    const source = { id: 1, date: "2026-09-05", name: "예시 노트북 할부 1/3", amount: 50000 };
    const records = [
      source,
      { id: 2, date: "2026-10-05", name: "예시노트북 2/3", amount: 50000 },
      { id: 3, date: "2026-11-05", name: "카드 할부금", amount: 50000 },
      { id: 4, date: "2026-11-06", name: "예시 커피", amount: 4500 },
      { id: 5, date: "2026-12-05", name: "예시 노트북 4/3", amount: 50000 },
    ];
    expect(matchInstallmentRecords(source, "2026-09-05", 3, records)).toEqual([
      { ...records[1], similar: true },
      { ...records[2], similar: false },
    ]);
  });
});
