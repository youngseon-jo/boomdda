import { GIFEncoder, applyPalette, quantize } from "gifenc";

export type GifFrame = { rgba: Uint8ClampedArray; delay: number };

/** Keeps every `step`-th frame and adds the dropped frames' delays to it, so playback speed stays the same. */
export function sampleFrames<T extends { delay: number }>(frames: T[], step: number): T[] {
  const kept: T[] = [];
  frames.forEach((frame, index) => {
    if (index % step === 0) kept.push({ ...frame });
    else kept[kept.length - 1].delay += frame.delay;
  });
  return kept;
}

/** Encodes fully drawn RGBA frames (delay in ms) as a looping GIF with 1-bit transparency. */
export function encodeGif(frames: GifFrame[], width: number, height: number) {
  const gif = GIFEncoder();
  for (const { rgba, delay } of frames) {
    const palette = quantize(rgba, 256, { format: "rgba4444", oneBitAlpha: true });
    const index = applyPalette(rgba, palette, "rgba4444");
    const transparentIndex = palette.findIndex((color) => color[3] === 0);
    // dispose 2 clears each frame before the next, so transparent pixels never show the previous frame.
    gif.writeFrame(index, width, height, {
      palette, delay, transparent: transparentIndex >= 0, transparentIndex: Math.max(transparentIndex, 0), dispose: 2,
    });
  }
  gif.finish();
  return gif.bytes();
}
