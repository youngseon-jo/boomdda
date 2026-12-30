import { expect, it } from "vitest";
import { isPhotoIncome, normalizePhotoRows, photoAuthMessage, photoDuplicateKey } from "../lib/photo-ledger";

it("uses the selected year for month-day headers and excludes displayed plus amounts", () => {
  const rows = normalizePhotoRows([
    { date: "11-07", merchant: "식당", amount: 12000, kind: "purchase", sign: "minus" },
    { date: "11-07", merchant: "정산", amount: 8000, kind: "purchase", sign: "plus" },
    { date: "11-07", merchant: "받은 돈", amount: 7000, kind: "incoming", sign: "none" },
    { date: "2025-11-07", merchant: "카페", amount: 2000, kind: "purchase", sign: "none" },
    { date: "02-30", merchant: "예시", amount: 2000, kind: "purchase", sign: "none" },
  ], "2026");
  expect(rows.filter((row) => !isPhotoIncome(row)).map(({ date, raw, yearInferred }) => [date, raw, yearInferred])).toEqual([
    ["2026-11-07", "식당", true], ["2025-11-07", "카페", undefined], [null, "예시", undefined],
  ]);
});

it("keeps known amounts and leaves ambiguous fields for review", () => {
  expect(normalizePhotoRows([
    { date: "2026-11-05", merchant: " 예시 카페 ", amount: -4500, card: "예시 카드" },
    { date: "2026-02-30", merchant: null, amount: 0, card: null },
  ])).toEqual([
    { date: "2026-11-05", raw: "예시 카페", amount: -4500, card: "예시 카드" },
    { date: null, raw: "", amount: null, card: "" },
  ]);
});

it("only discloses expiration when the provider reports it", () => {
  expect(photoAuthMessage("API key expired")).toContain("만료");
  expect(photoAuthMessage("invalid x-api-key")).toBe("사진 판독 연결을 확인해 주세요.");
});

it("normalizes a labeled cancellation even when the displayed amount is positive", () => {
  expect(normalizePhotoRows([
    { date: "2026-11-05", merchant: "예시 선물", amount: 37900, kind: "cancellation" },
    { date: "2026-11-05", merchant: "예시 환불", amount: -500, kind: "cancellation" },
  ])).toMatchObject([
    { amount: -37900, canceled: true },
    { amount: -500, canceled: true },
  ]);
});

it("separates purchases, receipts, and ambiguous transfers", () => {
  expect(normalizePhotoRows([
    { date: "2026-11-05", merchant: "식당", amount: 30000, kind: "purchase" },
    { date: "2026-11-05", merchant: "모임 정산", amount: 20000, kind: "incoming" },
    { date: "2026-11-05", merchant: "계좌 이동", amount: 10000, kind: "transfer" },
    { date: "2026-11-05", merchant: "알 수 없는 내역", amount: 6000, kind: "unknown" },
  ])).toMatchObject([
    { amount: 30000 },
    { amount: -20000, needsReview: "incoming" },
    { amount: 10000, needsReview: "transfer" },
    { amount: 6000, needsReview: "unknown" },
  ]);
});

it("requires the same date, amount and normalized name for a possible duplicate", () => {
  const original = photoDuplicateKey("2026-11-05", 30000, " Cafe  A ");
  expect(photoDuplicateKey("2026-11-05", 30000, "cafe a")).toBe(original);
  expect(photoDuplicateKey("2026-11-06", 30000, "cafe a")).not.toBe(original);
  expect(photoDuplicateKey("2026-11-05", -30000, "cafe a")).not.toBe(original);
  expect(photoDuplicateKey(null, 30000, "cafe a")).toBeNull();
});
