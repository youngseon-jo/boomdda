"use client";

import Link from "next/link";
import { useState } from "react";
import { WEEKDAYS, compactAmount, monthGridDates, weekDates } from "@/lib/ledger";
import { dayTone, toneClass } from "@/lib/holidays";
import { BbangwonStamp } from "@/components/bbangwon-stamp";
import { Chevron } from "@/components/chevron";

export type DayCell = { spend: number; bbangwon: boolean; logged: boolean };

/** Week by default; expands in place to the whole month. Equal 7 columns; long amounts abbreviated. */
export function HomeCalendar({ date, cells, friendId, friendName }: { date: string; cells: Record<string, DayCell>; friendId?: string; friendName?: string }) {
  const [expanded, setExpanded] = useState(false);
  const month = date.slice(0, 7);
  const dates = expanded ? monthGridDates(date) : weekDates(date);

  return (
    <section aria-label={expanded ? "월간 지출 달력" : "주간 지출 달력"} className="my-2.5 min-w-0 rounded-[13px] border border-line bg-card px-[5px] pt-[5px]">
      {friendName && <p className="px-2 pt-1 pb-1 text-xs font-bold text-muted">{friendName}님의 지출 달력</p>}
      <div id="home-calendar-grid" className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-0.5">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={`min-w-0 pt-1 pb-0.5 text-center text-[11px] leading-none ${i === 0 ? "text-red" : i === 6 ? "text-sat" : "text-muted"}`}>{w}</span>
        ))}
        {dates.map((d) => {
          const c = cells[d];
          const outside = !d.startsWith(month);
          const label = c?.bbangwon ? "" : c?.logged ? compactAmount(c.spend) : "";
          return (
            <Link
              key={d}
              href={friendId ? `/?${new URLSearchParams({ date: d, feed: "friend", who: friendId })}#${c?.logged || c?.bbangwon ? `friend-day-${friendId}-${d}` : "spending-feed"}` : `/calendar?date=${d}`}
              aria-label={`${d} ${c?.bbangwon ? "빵원" : c?.logged ? `${c.spend.toLocaleString("ko-KR")}원` : "기록 없음"}`}
              aria-current={d === date ? "date" : undefined}
              className={`relative grid h-[52px] min-w-0 grid-rows-[auto_10px] content-center justify-items-center gap-[7px] overflow-hidden rounded-[11px] border tabular-nums ${
                d === date ? "border-[#8b9981] bg-[#eeefe5]" : "border-transparent"
              } ${outside ? "text-[#818878]" : ""}`}
            >
              {c?.bbangwon && <BbangwonStamp size={44} compact className="absolute top-1/2 left-1/2 -translate-1/2 opacity-70 mix-blend-multiply" />}
              <strong className={`relative text-sm leading-none [text-shadow:0_0_3px_#fffefa,0_0_3px_#fffefa] ${outside ? "" : toneClass(dayTone(d))}`}>{Number(d.slice(8))}</strong>
              <small className={`max-w-full truncate text-[11px] leading-none font-bold ${c?.bbangwon ? "text-green-deep" : "text-muted"}`}>{label}</small>
            </Link>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-controls="home-calendar-grid"
        aria-expanded={expanded}
        className="block min-h-11 w-full border-t border-[#eeece3] text-xs font-extrabold text-green"
      >
        {expanded ? "달력 접기" : `${Number(month.slice(5))}월 전체 달력`} <Chevron up={expanded} />
      </button>
    </section>
  );
}
