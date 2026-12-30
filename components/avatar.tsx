"use client";

import { useState } from "react";

const TINTS = ["#d9e8a1", "#d4dfef", "#f2d3de", "#f4ddc1", "#e3d7f1", "#dbe3e1", "#eee6bc", "#cde7e4"];

/** Member photo or the default mascot emoji. */
export function Avatar({ url, seed, size = 28 }: { url: string | null; seed: string; size?: number | string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // Kakao can return HTTP profile URLs. Android WebView blocks mixed content.
  const src = url?.replace(/^http:\/\/(?=(?:[a-z0-9-]+\.)*kakaocdn\.net\/)/i, "https://");
  const dimension = typeof size === "number" ? `${size}px` : size;
  const tint = TINTS[[...seed].reduce((s, c) => s + c.charCodeAt(0), 0) % TINTS.length];
  return src && src !== failedSrc ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={src} src={src} alt="" onError={() => setFailedSrc(src)}
      className="shrink-0 rounded-full object-cover" style={{ width: dimension, height: dimension }} />
  ) : (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-full font-[family-name:var(--font-emoji)]"
      style={{ width: dimension, height: dimension, background: tint, fontSize: `calc(${dimension} * 0.58)` }}
    >
      🥺
    </span>
  );
}

/** 잔소리봇 face: the group's uploaded image, or 😠 by default. */
export function BotFace({ url, size = 36 }: { url: string | null; size?: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="shrink-0 rounded-full bg-card object-cover" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-card font-[family-name:var(--font-emoji)]" style={{ width: size, height: size, fontSize: size * 0.6 }}>
      😠
    </span>
  );
}
