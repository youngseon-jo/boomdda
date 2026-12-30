import { expect, it } from "vitest";
import { encodeGif, sampleFrames } from "@/lib/emoji-gif";
import { emojiImageType } from "@/lib/group-reactions";

it("drops frames without changing total playback time", () => {
  const frames = [10, 20, 30, 40, 50].map((delay) => ({ delay }));
  expect(sampleFrames(frames, 2).map((frame) => frame.delay)).toEqual([30, 70, 50]);
  expect(sampleFrames(frames, 1).map((frame) => frame.delay)).toEqual([10, 20, 30, 40, 50]);
  expect(frames[0].delay).toBe(10);
});

it("encodes frames as a GIF the server accepts", () => {
  const frame = (red: number) => {
    const rgba = new Uint8ClampedArray(8 * 6 * 4);
    for (let i = 0; i < rgba.length; i += 4) rgba.set(i < rgba.length / 2 ? [red, 0, 0, 255] : [0, 0, 0, 0], i);
    return { rgba, delay: 100 };
  };
  const bytes = Buffer.from(encodeGif([frame(255), frame(10)], 8, 6));
  expect(bytes.toString("latin1", 0, 6)).toBe("GIF89a");
  expect(bytes.readUInt16LE(6)).toBe(8);
  expect(bytes.readUInt16LE(8)).toBe(6);
  expect(emojiImageType(bytes)).toBe("gif");
});
