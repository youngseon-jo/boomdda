import { expect, it } from "vitest";
import { clampOffset, cropRect } from "@/lib/image-crop";

it("crops the centred short-side square at zoom 1", () => {
  expect(cropRect(0, 0, 1000, 500, 250, 1)).toEqual({ sx: 250, sy: 0, side: 500 });
});

it("shrinks the crop when zoomed and follows the drag", () => {
  // zoom 2 on a 1000x500 image in a 250 frame: scale 1, crop side 250.
  expect(cropRect(0, 0, 1000, 500, 250, 2)).toEqual({ sx: 375, sy: 125, side: 250 });
  // dragging the image right by 100 screen px shows 100 source px further left.
  expect(cropRect(100, 0, 1000, 500, 250, 2).sx).toBe(275);
});

it("stops the image from leaving empty edges", () => {
  expect(clampOffset(999, 999, 1000, 500, 250, 1)).toEqual({ x: 125, y: 0 });
  expect(clampOffset(-999, -999, 1000, 500, 250, 2)).toEqual({ x: -375, y: -125 });
  const edge = clampOffset(-999, 0, 1000, 500, 250, 1);
  expect(cropRect(edge.x, edge.y, 1000, 500, 250, 1).sx).toBe(500);
});
