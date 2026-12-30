import { describe, expect, it } from "vitest";
import { dayTone } from "@/lib/holidays";

describe("dayTone", () => {
  it("Saturday blue, Sunday red, weekday none", () => {
    expect(dayTone("2026-12-05")).toBe("sat");
    expect(dayTone("2026-12-06")).toBe("red");
    expect(dayTone("2026-12-03")).toBeNull();
  });
  it("public and substitute holidays are red, even on Saturday", () => {
    expect(dayTone("2026-12-25")).toBe("red"); // 성탄절 (금)
    expect(dayTone("2026-09-26")).toBe("red"); // 추석 연휴 (토)
    expect(dayTone("2026-08-17")).toBe("red"); // 광복절 대체공휴일 (월)
  });
});
