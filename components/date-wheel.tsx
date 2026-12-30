"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { daysInMonth, ymd } from "@/lib/ledger";
import { Chevron } from "@/components/chevron";

const ROW = 44;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Year-month trigger that opens a 연·월·일 wheel sheet. Confirm applies (?date=), cancel keeps the date. */
export function DateWheel({ date, className = "", syncDay = false, suffix }: {
  date: string; className?: string; syncDay?: boolean; suffix?: string;
}) {
  const [y0, m0, d0] = date.split("-").map(Number);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState({ y: y0, m: m0, d: d0 });
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();

  const cols = {
    y: range(2000, 2100),
    m: range(1, 12),
    d: range(1, daysInMonth(draft.y, draft.m)),
  } as const;
  const units = { y: "년", m: "월", d: "일" } as const;
  const labels = { y: "연도", m: "월", d: "일" } as const;

  function open() {
    setDraft({ y: y0, m: m0, d: d0 });
    dialog.current?.showModal();
    const place = (k: "y" | "m" | "d") => {
      const el = dialog.current?.querySelector<HTMLElement>(`[data-col="${k}"]`);
      if (el) el.scrollTop = ({ y: y0 - 2000, m: m0 - 1, d: d0 - 1 })[k] * ROW;
    };
    // Year/month lists never change length: place now (a delayed frame could override the user's first pick).
    place("y");
    place("m");
    requestAnimationFrame(() => place("d")); // day list re-renders for the reset month first
  }

  function choose(k: "y" | "m" | "d", v: number) {
    setDraft((cur) => {
      if (cur[k] === v) return cur;
      const next = { ...cur, [k]: v };
      next.d = Math.min(next.d, daysInMonth(next.y, next.m));
      return next;
    });
  }

  function onScroll(k: "y" | "m" | "d", el: HTMLElement) {
    choose(k, cols[k][Math.max(0, Math.min(cols[k].length - 1, Math.round(el.scrollTop / ROW)))]);
  }

  function confirm() {
    const q = new URLSearchParams(params);
    const picked = ymd(draft.y, draft.m, draft.d);
    q.set("date", picked);
    if (syncDay) q.set("day", picked);
    dialog.current?.close();
    router.push(`${path}?${q}`);
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={`날짜 선택, ${y0}년 ${m0}월 ${d0}일`}
        className={`min-h-11 rounded-lg font-black whitespace-nowrap ${className}`}
      >
        {y0}. {m0}. {suffix && <>{suffix} </>}<Chevron className="text-[18px]" />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="wheel-title"
        className="mx-auto mt-auto mb-0 w-full max-w-[640px] rounded-t-[23px] bg-card px-[17px] pt-3.5 pb-[max(18px,env(safe-area-inset-bottom))] text-ink"
      >
        <h2 id="wheel-title" className="mb-2 text-base font-bold">날짜 선택</h2>
        <div className="relative isolate grid grid-cols-[1.15fr_1fr_1fr] gap-1.5">
          <span aria-hidden className="absolute inset-x-0 top-[111px] -z-10 h-11 rounded-[10px] bg-chip-on" />
          {(["y", "m", "d"] as const).map((k) => (
            <div key={k} className="min-w-0 text-center">
              <span className="block h-[23px] text-[11px] font-bold text-muted">{labels[k]}</span>
              <div
                data-col={k}
                tabIndex={0}
                aria-label={labels[k]}
                onScroll={(e) => onScroll(k, e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  e.currentTarget.scrollTop += e.key === "ArrowUp" ? -ROW : ROW;
                }}
                className="h-[220px] snap-y snap-mandatory overflow-y-auto overscroll-contain py-[88px] [scrollbar-width:none]"
              >
                {cols[k].map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={draft[k] === v}
                    onClick={(e) => {
                      e.currentTarget.parentElement!.scrollTop = cols[k].indexOf(v) * ROW;
                      choose(k, v);
                    }}
                    className={`block h-11 w-full snap-center whitespace-nowrap ${draft[k] === v ? "text-xl font-extrabold text-green-deep" : "text-[17px] text-muted"}`}
                  >
                    {v}
                    {units[k]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-[10px] border border-line bg-card font-extrabold">
            취소
          </button>
          <button type="button" onClick={confirm} className="min-h-11 rounded-[10px] border border-green-deep bg-[#334933] font-extrabold text-card">
            확인
          </button>
        </div>
      </dialog>
    </>
  );
}
