import { describe, expect, it } from "vitest";
import { fixedScopeRange, parseFixedScope, scopeReachesFuture } from "@/lib/fixed-scope";

describe("fixed scope", () => {
  it("falls back to the single record for unknown input", () => {
    expect(parseFixedScope("month")).toBe("month");
    expect(parseFixedScope("everything")).toBe("entry");
    expect(parseFixedScope(null)).toBe("entry");
  });

  it("maps each scope to a date range", () => {
    expect(fixedScopeRange("entry", "2026-11-20")).toBeNull();
    expect(fixedScopeRange("month", "2026-11-20")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(fixedScopeRange("month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(fixedScopeRange("month", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(fixedScopeRange("after", "2026-11-20")).toEqual({ from: "2026-11-20", to: null });
    expect(fixedScopeRange("all", "2026-11-20")).toEqual({ from: null, to: null });
  });

  it("keeps the name for future records only when the scope reaches the future", () => {
    expect(scopeReachesFuture("entry")).toBe(false);
    expect(scopeReachesFuture("month")).toBe(false);
    expect(scopeReachesFuture("after")).toBe(true);
    expect(scopeReachesFuture("all")).toBe(true);
  });
});
