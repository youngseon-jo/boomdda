"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const TABS = [
  { href: "/", icon: "🏠", label: "홈" },
  { href: "/calendar", icon: "🗓️", label: "달력" },
  { href: "/entry", icon: "+", label: "빠른 입력", add: true },
  { href: "/inbox", icon: "📥", label: "수신함" },
  { href: "/settings", icon: "⚙️", label: "설정" },
];

export function TabBar({ inboxCount }: { inboxCount: number }) {
  const path = usePathname();
  const date = useSearchParams().get("date");
  const [latest, setLatest] = useState<{ initial: number; count: number } | null>(null);
  const count = latest?.initial === inboxCount ? latest.count : inboxCount;

  useEffect(() => {
    const controller = new AbortController();
    let current: AbortController | undefined;
    async function refreshCount() {
      if (document.visibilityState !== "visible" || controller.signal.aborted) return;
      current?.abort();
      const request = new AbortController();
      current = request;
      try {
        const response = await fetch("/api/inbox-count", { cache: "no-store", signal: request.signal });
        if (!response.ok) return;
        const { count } = await response.json();
        if (!request.signal.aborted && !controller.signal.aborted && Number.isInteger(count) && count >= 0) {
          setLatest({ initial: inboxCount, count });
        }
      } catch {
        // Keep the last count until the next refresh.
      }
    }
    void refreshCount();
    const timer = window.setInterval(refreshCount, 15_000);
    document.addEventListener("visibilitychange", refreshCount);
    window.addEventListener("focus", refreshCount);
    return () => {
      controller.abort();
      current?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshCount);
      window.removeEventListener("focus", refreshCount);
    };
  }, [path, inboxCount]);
  // Home, calendar and quick entry share the selected date.
  const withDate = (href: string) =>
    date && (href === "/" || href === "/calendar" || href === "/entry") ? `${href}?date=${date}` : href;

  return (
    <nav
      aria-label="하단 메뉴"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto grid w-full max-w-[640px] grid-cols-5 border-t border-line bg-paper px-1 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
    >
      {TABS.map((t) => {
        const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={withDate(t.href)}
            aria-current={active ? "page" : undefined}
            className={`relative flex min-h-[54px] min-w-0 flex-col items-center justify-end whitespace-nowrap text-[clamp(10px,3.05vw,11px)] leading-tight font-extrabold ${
              active || t.add ? "text-green-deep" : "text-muted"
            }`}
          >
            {/* 모든 아이콘을 같은 35px 칸에 넣어 글자 줄과 간격을 맞춘다. */}
            <span aria-hidden className="mb-0.5 grid h-[35px] w-[38px] place-items-center">
              {t.add ? (
                <span className="grid size-full place-items-center rounded-[13px] border border-lime-line bg-lime text-[27px] leading-none">+</span>
              ) : (
                <span className="font-[family-name:var(--font-emoji)] text-[24px] leading-none">{t.icon}</span>
              )}
            </span>
            {t.label}
            {t.href === "/inbox" && count > 0 && (
              <span className="absolute top-0.5 left-1/2 -translate-y-0.5 rounded-full border border-paper bg-red px-1.5 py-0.5 text-[11px] leading-none font-black text-white tabular-nums">
                <span aria-hidden>{count > 99 ? "99+" : count}</span>
                <span className="sr-only">{count}건 등록 대기</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
