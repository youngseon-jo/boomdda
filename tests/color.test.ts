import { describe, expect, it } from "vitest";
import { hexToRgb, hsvToHex, hsvToRgb, rgbToHex, rgbToHsv } from "@/lib/color";

describe("color math", () => {
  it("converts the reference purple both ways", () => {
    expect(hexToRgb("#8735FF")).toEqual({ r: 135, g: 53, b: 255 });
    expect(rgbToHex({ r: 135, g: 53, b: 255 })).toBe("#8735ff");
    expect(hsvToHex(rgbToHsv({ r: 135, g: 53, b: 255 }))).toBe("#8735ff");
  });

  it("maps hue corners", () => {
    expect(hsvToRgb({ h: 0, s: 1, v: 1 })).toEqual({ r: 255, g: 0, b: 0 });
    expect(hsvToRgb({ h: 120, s: 1, v: 1 })).toEqual({ r: 0, g: 255, b: 0 });
    expect(hsvToRgb({ h: 240, s: 1, v: 1 })).toEqual({ r: 0, g: 0, b: 255 });
    expect(hsvToHex({ h: 200, s: 0, v: 1 })).toBe("#ffffff");
    expect(hsvToHex({ h: 200, s: 1, v: 0 })).toBe("#000000");
  });

  it("round-trips every standard swatch", () => {
    for (const hex of ["#c5ed9e", "#a9ddff", "#3a1e51", "#ffffff", "#171717", "#d44242"]) {
      expect(hsvToHex(rgbToHsv(hexToRgb(hex)!))).toBe(hex);
    }
  });

  it("rejects bad hex", () => {
    expect(hexToRgb("#12345")).toBeNull();
    expect(hexToRgb("zzzzzz")).toBeNull();
    expect(hexToRgb("8735ff")).toEqual({ r: 135, g: 53, b: 255 });
  });
});
