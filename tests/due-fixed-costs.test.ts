import { expect, it } from "vitest";
import { dueFixedCosts } from "../lib/ledger";

it("lists last month's fixed costs that are due but not registered this month", () => {
  const last = [
    { date: "2026-11-05", name: "통신비", amount: 12340 },
    { date: "2026-11-25", name: "구독", amount: 13500 },
    { date: "2026-11-10", name: "월세", amount: 500000 },
    { date: "2026-11-02", name: "통신비", amount: 1000 },
  ];
  expect(dueFixedCosts(last, new Set(["월세"]), "2026-12-16")).toEqual([
    { date: "2026-12-05", name: "통신비", amount: 12340 },
  ]);
  // A day missing from this month moves to its last day.
  expect(dueFixedCosts([{ date: "2026-01-31", name: "보험", amount: 30000 }], new Set(), "2026-02-28"))
    .toEqual([{ date: "2026-02-28", name: "보험", amount: 30000 }]);
});

it("names at most two fixed costs in the nag", async () => {
  const { fixedDueNotice } = await import("../lib/notify");
  expect(fixedDueNotice(["건보"]).body).toBe("건보 — 낼 날짜가 지났어요. 수신함에서 확인해 주세요.");
  expect(fixedDueNotice(["건보", "통신비", "구독"])).toMatchObject({
    title: "고정비 3건 아직 등록 안 했어요", body: "건보, 통신비 외 1건 — 낼 날짜가 지났어요. 수신함에서 확인해 주세요.", url: "/inbox?tab=fixed",
  });
});
