"use client";

import { useEffect, useRef, useState } from "react";
import { hexToRgb, hsvToHex, hsvToRgb, rgbToHsv, type Hsv, type Rgb } from "@/lib/color";

const RECENT_KEY = "bb_recent_colors";
const HUES = "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function readRecent(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === "string" && !!hexToRgb(c)).slice(0, 5) : [];
  } catch {
    return [];
  }
}

/** 적용한 색을 이 기기의 "최근에 사용한 색상"(5개)에 넣는다. */
export function rememberColor(hex: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...readRecent().filter((c) => c !== hex)].slice(0, 5)));
  } catch {
    // 저장 공간을 못 쓰면 최근 색만 빠진다.
  }
}

/**
 * 사용자 지정 색 고르기 (휴대폰 사진 앱의 색상 창 형식). 무지개 판: 가로 색조, 위로 갈수록 흰색.
 * 막대: 밝기. 색상 코드·RGB 직접 입력, 최근 색 5개. 스포이드는 휴대폰 웹에서 안 돼서 없음.
 */
export function ColorSpectrum({ initial, original, onChange }: { initial: string; original: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(hexToRgb(initial) ?? hexToRgb(original) ?? { r: 197, g: 237, b: 158 }));
  const latest = useRef(hsv);
  const [hexText, setHexText] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  // localStorage는 화면이 뜬 뒤에만 읽을 수 있다.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setRecent(readRecent()), []);

  const hex = hsvToHex(hsv);
  const rgb = hsvToRgb(hsv);
  const pure = hsvToHex({ h: hsv.h, s: hsv.s, v: 1 });

  function update(next: Hsv, keepText = false) {
    latest.current = next;
    setHsv(next);
    if (!keepText) setHexText(null);
    onChange(hsvToHex(next));
  }

  function drag(e: React.PointerEvent<HTMLDivElement>, apply: (x: number, y: number) => Hsv) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const at = (p: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      update(apply(clamp((p.clientX - r.left) / r.width), clamp((p.clientY - r.top) / r.height)));
    };
    at(e);
    const move = (p: PointerEvent) => at(p);
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function setRgb(key: keyof Rgb, text: string) {
    if (text === "") return;
    update(rgbToHsv({ ...rgb, [key]: Math.round(Math.min(255, Math.max(0, Number(text) || 0))) }));
  }

  return (
    <div className="grid gap-4">
      <div
        role="slider"
        tabIndex={0}
        aria-label="색 고르기 판 (좌우 화살표: 색조, 위아래 화살표: 흰색 정도)"
        aria-valuetext={hex.toUpperCase()}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuemin={0}
        aria-valuemax={360}
        onPointerDown={(e) => drag(e, (x, y) => ({ ...latest.current, h: Math.min(x * 360, 359.9), s: y }))}
        onKeyDown={(e) => {
          const { h, s, v } = latest.current;
          const step = ({ ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] } as Record<string, number[]>)[e.key];
          if (!step) return;
          e.preventDefault();
          update({ h: (h + step[0] + 360) % 360, s: clamp(s + step[1]), v });
        }}
        className="relative aspect-[6/5] max-h-72 w-full cursor-crosshair touch-none rounded-md border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-deep"
        style={{ background: `linear-gradient(to bottom,#fff,transparent),${HUES}` }}
      >
        <span aria-hidden className="pointer-events-none absolute size-7 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#0004]"
          style={{ left: `${(hsv.h / 360) * 100}%`, top: `${hsv.s * 100}%`, backgroundColor: hex }} />
      </div>

      <div className="flex items-center gap-3">
        <div
          role="slider"
          tabIndex={0}
          aria-label="밝기"
          aria-valuenow={Math.round(hsv.v * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${Math.round(hsv.v * 100)}%`}
          onPointerDown={(e) => drag(e, (x) => ({ ...latest.current, v: x }))}
          onKeyDown={(e) => {
            const d = ({ ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 } as Record<string, number>)[e.key];
            if (d === undefined) return;
            e.preventDefault();
            update({ ...latest.current, v: clamp(latest.current.v + d) });
          }}
          className="relative h-7 flex-1 cursor-pointer touch-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-deep"
          style={{ background: `linear-gradient(to right,#000,${pure})` }}
        >
          <span aria-hidden className="pointer-events-none absolute top-1/2 size-6 -translate-1/2 rounded-full border-2 border-white bg-white shadow-[0_0_0_1px_#0003]"
            style={{ left: `clamp(12px, ${hsv.v * 100}%, calc(100% - 12px))` }} />
        </div>
        <span className="w-12 text-right text-sm tabular-nums">{Math.round(hsv.v * 100)} %</span>
      </div>

      <div className="grid grid-cols-[56px_minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] items-center gap-2">
        <span aria-hidden className="grid h-11 grid-cols-2 overflow-hidden rounded-lg border border-line">
          <span style={{ backgroundColor: original }} />
          <span className="border-l border-white/70" style={{ backgroundColor: hex }} />
        </span>
        <label className="grid min-w-0 gap-1 text-center text-[11px] font-semibold text-muted">
          색상 코드
          <input
            value={hexText ?? hex.toUpperCase()}
            maxLength={7}
            spellCheck={false}
            autoCapitalize="characters"
            onChange={(e) => {
              setHexText(e.target.value);
              const parsed = hexToRgb(e.target.value);
              if (parsed) update(rgbToHsv(parsed), true);
            }}
            onBlur={() => setHexText(null)}
            className="min-h-9 min-w-0 rounded-md bg-soft px-1 text-center font-mono text-sm text-ink"
          />
        </label>
        {([["r", "빨간색"], ["g", "녹색"], ["b", "파란색"]] as const).map(([key, title]) => (
          <label key={key} className="grid min-w-0 gap-1 text-center text-[11px] font-semibold text-muted">
            {title}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={255}
              value={rgb[key]}
              onChange={(e) => setRgb(key, e.target.value)}
              className="min-h-9 min-w-0 rounded-md bg-soft text-center text-sm text-ink tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
            />
          </label>
        ))}
      </div>

      <div className="grid gap-2">
        <p className="flex items-center gap-2 text-xs font-semibold text-muted">
          최근에 사용한 색상 <span aria-hidden className="flex-1 border-t border-dotted border-line" />
        </p>
        <div className="flex gap-2">
          {Array.from({ length: 5 }, (_, i) => recent[i]).map((c, i) =>
            c ? (
              <button key={c} type="button" aria-label={`최근 색 ${c}`} onClick={() => update(rgbToHsv(hexToRgb(c)!))}
                className="size-10 rounded-full border border-black/10" style={{ backgroundColor: c }} />
            ) : (
              <span key={`empty-${i}`} aria-hidden className="size-10 rounded-full bg-soft" />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
