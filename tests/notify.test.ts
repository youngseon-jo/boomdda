import { describe, expect, it } from "vitest";
import { isPushEndpoint, overtakes, rankChanges, reminderTargets } from "../lib/notify";

const row = (user_id: string, total: number, group_id = "g1") => ({ group_id, group_name: "예시방", user_id, total });

describe("rankChanges", () => {
  it("tells only members whose rank moved this month", () => {
    const totals = [row("a", 50000), row("b", 10000), row("c", 30000)];
    const snaps = [
      { group_id: "g1", user_id: "a", month: "2026-12-01", rank: 1 },
      { group_id: "g1", user_id: "b", month: "2026-12-01", rank: 3 },
      { group_id: "g1", user_id: "c", month: "2026-12-01", rank: 2 },
    ];
    const { next, notices } = rankChanges(totals, snaps, "2026-12-01");
    expect(next).toHaveLength(3);
    expect(notices.get("a")?.body).toContain("‘예시방’ 1등 → 3등");
    expect(notices.get("a")?.title).toBe("밤사이 순위가 밀렸어요");
    expect(notices.get("b")?.title).toBe("밤사이 순위가 올랐어요");
    expect(notices.has("c")).toBe(false);
  });

  it("stays quiet on a new month, a first snapshot, or a group of one", () => {
    const old = [{ group_id: "g1", user_id: "a", month: "2026-11-01", rank: 2 }];
    expect(rankChanges([row("a", 1), row("b", 2)], old, "2026-12-01").notices.size).toBe(0);
    expect(rankChanges([row("a", 1), row("b", 2)], [], "2026-12-01").notices.size).toBe(0);
    const solo = [{ group_id: "g2", user_id: "a", month: "2026-12-01", rank: 5 }];
    expect(rankChanges([row("a", 1, "g2")], solo, "2026-12-01").notices.size).toBe(0);
  });

  it("joins several groups into one notice", () => {
    const totals = [row("a", 9, "g1"), row("b", 1, "g1"), row("a", 1, "g2"), row("c", 9, "g2")];
    const snaps = [
      { group_id: "g1", user_id: "a", month: "2026-12-01", rank: 1 },
      { group_id: "g2", user_id: "a", month: "2026-12-01", rank: 2 },
    ];
    const body = rankChanges(totals, snaps, "2026-12-01").notices.get("a")?.body ?? "";
    expect(body.split("\n")).toHaveLength(3);
  });
});

describe("isPushEndpoint", () => {
  it("accepts browser push services only", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isPushEndpoint("https://evil.com/fcm.googleapis.com")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(isPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isPushEndpoint("not a url")).toBe(false);
  });
});

describe("reminderTargets", () => {
  it("skips members who closed today and reminds members of multiple groups once", () => {
    expect(reminderTargets(["a", "a", "b", "c"], ["b"])).toEqual(["a", "c"]);
  });
});

describe("overtakes", () => {
  const g = (user_id: string, total: number, group_id = "g1") => ({ group_id, group_name: "붐따들", user_id, total });
  const was = (user_id: string, total: number, month = "2026-12-01", group_id = "g1") => ({ group_id, user_id, month, total });
  const names = new Map([["g1:a", "별"], ["g1:b", "달"], ["g1:c", "해"]]);

  it("tells the one who got passed, by name and rank, and nobody else", () => {
    // a spent less (refund) and went from last to first, passing b and c.
    const { notices, next } = overtakes([g("a", 1000), g("b", 2000), g("c", 3000)],
      [was("a", 5000), was("b", 2000), was("c", 3000)], "2026-12-01", names);
    expect([...notices.keys()].sort()).toEqual(["b", "c"]);
    expect(notices.get("b")!.body).toBe("‘붐따들’ 별님이 나를 앞질렀어요. 1등 → 2등\n거지..될거야?");
    expect(notices.get("c")!.body).toContain("2등 → 3등");
    expect(next).toContainEqual(was("a", 1000));
  });

  it("says nothing when the mover falls behind by spending more", () => {
    // b spent more and fell behind c: c moved up passively, b did it to themselves.
    const { notices } = overtakes([g("a", 1000), g("b", 4000), g("c", 3000)],
      [was("a", 1000), was("b", 2000), was("c", 3000)], "2026-12-01", names);
    expect(notices.size).toBe(0);
  });

  it("stays quiet for ties, a new month, a new member and a group of one", () => {
    const month = "2026-12-01";
    expect(overtakes([g("a", 2000), g("b", 2000)], [was("a", 3000), was("b", 2000)], month, names).notices.size).toBe(0);
    expect(overtakes([g("a", 1000), g("b", 2000)], [was("a", 3000, "2026-11-01"), was("b", 2000, "2026-11-01")], month, names).notices.size).toBe(0);
    expect(overtakes([g("a", 1000), g("b", 2000), g("c", 0)], [was("a", 1000), was("b", 2000)], month, names).notices.size).toBe(0);
    expect(overtakes([g("a", 1000, "solo")], [was("a", 3000, month, "solo")], month, names).notices.size).toBe(0);
  });
});
