import { describe, expect, it } from "vitest";
import { originalFeedPath, searchOptions, searchOr, searchPage, searchUserIds } from "../lib/feed-search";

describe("feed search", () => {
  it("defaults to the full period, uses KST month, and validates ranges", () => {
    const today = "2026-12-21";
    expect(searchOptions({q: " 커피 "}, today)).toMatchObject({ q: "커피", scope: "all", period: "all", bounds: { from: "", to: today } });
    expect(searchOptions({period: "month",date: "2025-01-01"}, today).bounds).toEqual({from: "2026-12-01",to: today});
    expect(searchOptions({period: "custom", from:"2026-12-10",to:"2026-12-01"}, today).valid).toBe(false);
  });
  it("restricts selection to the active group", () => {
    const members = ["me","a","b"];
    expect(searchUserIds("all","me",members,"")).toEqual(members);
    expect(searchUserIds("mine","me",members,"")).toEqual(["me"]);
    expect(searchUserIds("friends","me",members,"")).toEqual(["a","b"]);
    expect(searchUserIds("person","me",members,"b")).toEqual(["b"]);
    expect(searchUserIds("person","me",members,"other")).toEqual([]);
  });
  it("does not allow supported filter syntax to replace a literal keyword", () => {
    expect(searchOr("커피")).toBe('name.imatch."커피",plea.imatch."커피"');
    expect(searchOr('x,"a*')).toContain('x,\\"a\\\\*');
  });
  it("keeps all matching entries on one date on the same page", () => {
    const rows = [
      {id:1,date:"2026-10-01"},{id:2,date:"2026-10-02"},{id:3,date:"2026-10-02"},{id:4,date:"2026-10-03"},
    ];
    const {page,next} = searchPage(rows,"",2);
    expect(page.map(row => row.id)).toEqual([4,3,2]);
    expect(next).toBe("2026-10-02");
    expect(searchPage(rows,next,2).page.map(row => row.id)).toEqual([1]);
  });
  it("opens own and friend original feed records", () => {
    const record = {id:7,date:"2026-12-01",user_id:"a"};
    expect(originalFeedPath(record,"me")).toBe("/?date=2026-12-01&feed=friend&focus=record-7&who=a#record-7");
    expect(originalFeedPath(record,"a")).toBe("/?date=2026-12-01&feed=mine&focus=record-7#record-7");
  });
});
