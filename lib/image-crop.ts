// Square crop frame of `view` px over an image of w×h source px.
// zoom 1 = the image just covers the frame; (x, y) = image centre offset from the frame centre, in screen px.

export function cropScale(w: number, h: number, view: number, zoom: number) {
  return (view / Math.min(w, h)) * zoom;
}

/** Keeps the image covering the whole frame, so the crop never has empty edges. */
export function clampOffset(x: number, y: number, w: number, h: number, view: number, zoom: number) {
  const scale = cropScale(w, h, view, zoom);
  const maxX = (w * scale - view) / 2;
  const maxY = (h * scale - view) / 2;
  return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
}

/** The frame's square in source pixels. */
export function cropRect(x: number, y: number, w: number, h: number, view: number, zoom: number) {
  const scale = cropScale(w, h, view, zoom);
  const side = view / scale;
  return { sx: w / 2 - x / scale - side / 2, sy: h / 2 - y / scale - side / 2, side };
}
