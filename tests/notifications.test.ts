import { describe, expect, it } from "vitest";
import { groupNotifications, joinNames, timeAgo, unreadLineCounts, type NotificationRow } from "../lib/notifications";

const row = (over: Partial<NotificationRow>): NotificationRow => ({
  id: 1, kind: "reaction", group_id: "g1", actor_name: "별", entry_id: 10, entry_name: "커피", entry_date: "2026-12-08",
  day: null, value: "👍", title: null, body: null, url: null, created_at: "2026-12-09T10:00:00Z", read_at: null, gone: false, ...over,
});

describe("groupNotifications", () => {
  it("merges reactions on one entry into one line with every name and emoji", () => {
    const [line, ...rest] = groupNotifications([
      row({ id: 3, actor_name: "달", value: "👎", read_at: "2026-12-09T11:00:00Z" }),
      row({ id: 2, actor_name: "별", value: "👍" }),
      row({ id: 1, actor_name: "달", value: "👍", read_at: "2026-12-09T11:00:00Z" }),
    ]);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ ids: [3, 2, 1], unread: true, values: ["👎", "👍"], href: "/?date=2026-12-08&feed=mine&reaction=record-10" });
    expect(line.text).toBe("달·별님이 내 [커피]에 반응했어요.");
  });

  it("keeps different targets and groups apart, newest first", () => {
    const lines = groupNotifications([
      row({ id: 3, entry_id: null, entry_name: null, entry_date: null, day: "2026-12-07" }),
      row({ id: 2, group_id: "g2" }),
      row({ id: 1 }),
    ]);
    expect(lines.map((l) => l.ids)).toEqual([[3], [2], [1]]);
    expect(lines[0].text).toBe("별님이 내 12월 7일 빵원 카드에 반응했어요.");
    expect(lines[0].href).toBe("/?date=2026-12-07&feed=mine&reaction=bbangwon-2026-12-07");
  });

  it("does not link a deleted entry", () => {
    const [line] = groupNotifications([row({ gone: true, entry_name: null })]);
    expect(line.href).toBeNull();
    expect(line.text).toBe("별님이 내 볼 수 없는 기록에 반응했어요.");
  });

  it("shows rank and close notices one per row with their stored text", () => {
    const lines = groupNotifications([
      row({ id: 2, kind: "rank", group_id: null, actor_name: null, entry_id: null, value: null, title: "밤사이 순위가 올랐어요", body: "4위 → 2위", url: "/" }),
      row({ id: 1, kind: "rank", group_id: null, actor_name: null, entry_id: null, value: null, title: "밤사이 순위가 밀렸어요", body: null, url: "/" }),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ text: "밤사이 순위가 올랐어요", detail: "4위 → 2위", href: "/", values: [] });
  });
});

it("joinNames counts names past three", () => {
  expect(joinNames(["a", "b", "c", "d", "e"])).toBe("a·b·c 외 2명");
  expect(joinNames(["a", "b"])).toBe("a·b");
});

it("timeAgo uses short Korean relative time, then the KST date", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  expect(timeAgo("2026-12-09T11:59:40Z", now)).toBe("방금");
  expect(timeAgo("2026-12-09T11:48:00Z", now)).toBe("12분 전");
  expect(timeAgo("2026-12-09T09:00:00Z", now)).toBe("3시간 전");
  expect(timeAgo("2026-12-08T11:00:00Z", now)).toBe("어제");
  expect(timeAgo("2026-12-04T12:00:00Z", now)).toBe("5일 전");
  expect(timeAgo("2026-11-01T16:00:00Z", now)).toBe("11월 2일");
});

it("unreadLineCounts counts lines, not rows", () => {
  const counts = unreadLineCounts([
    { user_id: "u", id: 1, kind: "reaction", group_id: "g", entry_id: 5, day: null },
    { user_id: "u", id: 2, kind: "reaction", group_id: "g", entry_id: 5, day: null },
    { user_id: "u", id: 3, kind: "rank", group_id: null, entry_id: null, day: null },
    { user_id: "v", id: 4, kind: "reaction", group_id: "g", entry_id: null, day: "2026-12-07" },
  ]);
  expect(counts).toEqual(new Map([["u", 2], ["v", 1]]));
});
