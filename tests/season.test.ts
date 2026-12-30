import { expect, it } from "vitest";
import { lastMonth, seasonResult } from "../lib/season";

const person = (userId: string, total: number) => ({ userId, nickname: userId, avatarUrl: null, total, midJoin: false });

it("ranks the month and gives the three titles", () => {
  const people = [person("a", 300000), person("b", 120000), person("c", 120000), person("d", 500000)];
  const entries = [{ user_id: "a", date: "2026-11-03", counted_amount: 5000 }];
  const closes = [
    { user_id: "a", date: "2026-11-02" }, { user_id: "a", date: "2026-11-03" }, // 11-03 had spending: not 빵원
    { user_id: "d", date: "2026-11-02" }, { user_id: "d", date: "2026-11-04" },
  ];
  for (const { userId } of people) {
    for (let day = 1; day <= 30; day++) {
      const date = `2026-11-${String(day).padStart(2, "0")}`;
      if (closes.some((close) => close.user_id === userId && close.date === date) ||
          entries.some((entry) => entry.user_id === userId && entry.date === date)) continue;
      entries.push({ user_id: userId, date, counted_amount: 1000 });
    }
  }
  const s = seasonResult(people, entries, closes, "2026-11");
  expect(s.rows.map((r) => [r.userId, r.rank, r.bbangwon])).toEqual([["b", 1, 0], ["c", 1, 0], ["a", 3, 1], ["d", 4, 2]]);
  expect(s.saver.map((r) => r.userId)).toEqual(["b", "c"]);
  expect(s.last.map((r) => r.userId)).toEqual(["d"]);
  expect(s.bbangwonKing.map((r) => r.userId)).toEqual(["d"]);
  expect(s.line).toBeTruthy();
});

it("gives no titles alone, and no 꼴등 when everyone ties", () => {
  expect(seasonResult([person("a", 1000)], [], [{ user_id: "a", date: "2026-11-01" }], "2026-11"))
    .toMatchObject({ saver: [], last: [], bbangwonKing: [] });
  const tie = seasonResult(
    ["a", "b"].map((id) => ({ ...person(id, 0), joinedOn: "2026-11-30" })),
    [], ["a", "b"].map((id) => ({ user_id: id, date: "2026-11-30" })), "2026-11",
  );
  expect(tie.saver).toHaveLength(2);
  expect(tie.last).toEqual([]);
  expect(tie.bbangwonKing).toHaveLength(2);
});

it("excludes incomplete members and skips those who joined after the season", () => {
  const people = [
    { ...person("done", 1000), joinedOn: "2026-11-29" },
    { ...person("gap", 0), joinedOn: "2026-11-29" },
    { ...person("next", 0), joinedOn: "2026-12-01" },
    { ...person("imported", 1000), joinedOn: "2026-12-01" },
  ];
  const entries = [
    { user_id: "done", date: "2026-11-29", counted_amount: 1000 },
    { user_id: "gap", date: "2026-11-29", counted_amount: 1000, review_status: "pending" },
    { user_id: "imported", date: "2026-11-29", counted_amount: 1000 },
  ];
  const closes = ["done", "gap"].map((user_id) => ({ user_id, date: "2026-11-30" }));
  const result = seasonResult(people, entries, closes, "2026-11");
  expect(result.rows.map((row) => row.userId)).toEqual(["done"]);
  expect(result.unfinished.map((row) => row.userId)).toEqual(["gap", "imported"]);
  expect(result.saver).toEqual([]);
});

it("finds the previous month across the year", () => {
  expect(lastMonth("2026-12-01")).toBe("2026-11");
  expect(lastMonth("2027-01-15")).toBe("2026-12");
});

it("ranks unfinished members live and only reminds about elapsed days", () => {
  const people = [
    { ...person("a", 1000), joinedOn: "2026-12-01" },
    { ...person("b", 0), joinedOn: "2026-12-03" },
  ];
  const entries = [{ user_id: "a", date: "2026-12-01", counted_amount: 1000 },
    { user_id: "a", date: "2026-12-02", counted_amount: 500, review_status: "pending" }];
  const closes = [{ user_id: "b", date: "2026-12-03" }];
  const result = seasonResult(people, entries, closes, "2026-12", "2026-12-04");
  expect(result.rows.map((row) => row.userId)).toEqual(["b", "a"]);
  expect(result.unfinished.map(({ userId, missingDates }) => [userId, missingDates])).toEqual([["a", ["2026-12-02", "2026-12-03"]]]);
  expect(result.bbangwonKing.map((row) => row.userId)).toEqual(["b"]);
});
