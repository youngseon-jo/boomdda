"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";

/** Swipe left = next month, swipe right = previous month. Only clear horizontal swipes count, so vertical scroll and long-press stay untouched. */
export function SwipeMonth({ prev, next, children, className }: { prev: string; next: string; children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div className={className}
      onTouchStart={(e) => {
        const t = e.touches[0];
        // Popups (date wheel, 빵원 card) sit inside the page but are not the page.
        if ((e.target as HTMLElement).closest("dialog")) { start.current = null; return; }
        // A sideways-scrolling strip inside (rank list, friend chips) keeps its own swipe.
        for (let el = e.target as HTMLElement | null; el && el !== e.currentTarget; el = el.parentElement) {
          if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible") { start.current = null; return; }
        }
        start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const s = start.current;
        start.current = null;
        if (!s) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        router.push(dx < 0 ? next : prev, { scroll: false });
      }}>
      {children}
    </div>
  );
}
