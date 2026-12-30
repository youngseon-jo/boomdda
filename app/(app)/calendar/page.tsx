import Link from "next/link";
import { dayTone, toneClass } from "@/lib/holidays";
import { BbangwonStamp } from "@/components/bbangwon-stamp";
import { DateWheel } from "@/components/date-wheel";
import { SwipeMonth } from "@/components/swipe-month";
import { setDayClosed } from "../actions";
import { loadMonth, pickDate } from "@/lib/data";
import { WEEKDAYS, addMonths, compactAmount, isBbangwon, monthGridDates, won } from "@/lib/ledger";

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const sp = await searchParams;
  const date = await pickDate(sp.date);
  const m = await loadMonth(date);
  const mine = m.entries.filter((e) => e.user_id === m.userId);
  const dayOf = (d: string) => mine.filter((e) => e.date === d);
  const month = date.slice(0, 7);
  const items = dayOf(date);
  const closed = m.closed.has(date);
  const bbangwon = isBbangwon(closed, items);
  const total = mine.reduce((s, e) => s + e.counted_amount, 0);
  const variable = mine.filter((e) => !e.is_fixed).reduce((s, e) => s + e.counted_amount, 0);

  return (
    <SwipeMonth prev={`/calendar?date=${addMonths(date, -1)}`} next={`/calendar?date=${addMonths(date, 1)}`} className="pt-3">
    <main>
      <h1 className="sr-only">달력</h1>
      <div className="grid grid-cols-[44px_1fr_44px] items-center rounded-[14px] bg-hero px-1 py-1.5 text-center text-hero-ink">
        <Link href={`/calendar?date=${addMonths(date, -1)}`} aria-label="이전 달" className="grid h-11 place-items-center text-[25px]">‹</Link>
        <div className="grid justify-items-center">
          <DateWheel date={date} className="text-[19px]" />
          <small className="flex flex-wrap justify-center gap-x-2 text-[11px] text-lime tabular-nums"><span>전체 지출 {won(total)}</span><span aria-hidden className="opacity-60">/</span><span>경쟁지출 {won(variable)}</span></small>
        </div>
        <Link href={`/calendar?date=${addMonths(date, 1)}`} aria-label="다음 달" className="grid h-11 place-items-center text-[25px]">›</Link>
      </div>

      <div className="mt-2.5 grid grid-cols-[repeat(7,minmax(0,1fr))] gap-px rounded-[14px] border border-line bg-card p-[5px]">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={`py-1 text-center text-xs ${i === 0 ? "text-red" : i === 6 ? "text-sat" : "text-[#63685e]"}`}>{w}</span>
        ))}
        {monthGridDates(date).map((d) => {
          if (!d.startsWith(month)) return <span key={d} aria-hidden />;
          const es = dayOf(d);
          const spend = es.filter((e) => !e.is_fixed).reduce((s, e) => s + e.counted_amount, 0);
          const bb = isBbangwon(m.closed.has(d), es);
          return (
            <Link
              key={d}
              href={`/calendar?date=${d}`}
              aria-current={d === date ? "date" : undefined}
              aria-label={bb ? `${Number(d.slice(8))}일 빵원` : undefined}
              className={`relative grid min-h-[52px] min-w-0 content-center justify-items-center gap-[7px] rounded-lg border tabular-nums ${d === date ? "border-[#859977] bg-[#e8eddf]" : "border-transparent"}`}
            >
              {bb && <BbangwonStamp size={50} compact className="absolute top-1/2 left-1/2 -translate-1/2 opacity-70 mix-blend-multiply" />}
              <strong className={`relative text-sm leading-none [text-shadow:0_0_3px_#fffefa,0_0_3px_#fffefa] ${toneClass(dayTone(d))}`}>{Number(d.slice(8))}</strong>
              <small className={`min-h-2.5 max-w-full truncate text-[11px] leading-none ${bb ? "font-bold text-green-deep" : "text-[#4f5c4f]"}`}>
                {bb ? "" : spend ? compactAmount(spend) : ""}
              </small>
            </Link>
          );
        })}
      </div>

      <section className="mt-3 border-t border-[#dedfd2] px-0.5 pt-2">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-black">{Number(date.slice(5, 7))}월 {Number(date.slice(8))}일</h2>
            <small className="text-xs text-muted">{items.length ? `지출 ${items.length}건` : bbangwon ? "빵원 성공" : "지출 내역"}</small>
          </div>
          <strong className="text-xl tabular-nums">{won(items.reduce((s, e) => s + e.counted_amount, 0))}</strong>
        </div>
        {items.map((e) => (
          <Link key={e.id} href={`/entry/${e.id}?back=${encodeURIComponent(`/calendar?date=${date}`)}`} className="flex min-h-[42px] flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-line py-2">
            <span className={`min-w-0 flex-1 basis-24 [overflow-wrap:anywhere] ${e.canceled_at ? "text-muted line-through" : ""}`}>{e.name}{!e.canceled_at && !e.installment && e.counted_amount !== e.amount && <small className="ml-1 text-[11px] font-normal text-red no-underline">(부분 취소)</small>}</span>
            {e.fixed_kind && <small data-fixed-kind={e.fixed_kind} className="fixed-kind-label rounded-full border px-1.5 text-xs">{e.is_fixed ? "생존고정비" : "선택고정비"}</small>}
            <span className="ml-auto shrink-0 font-black whitespace-nowrap tabular-nums">{won(e.counted_amount)}</span>
          </Link>
        ))}
        {!items.length && <p className="py-3 text-muted">기록된 지출이 없어요.</p>}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <Link href={`/entry?date=${date}`} className="grid min-h-11 place-items-center rounded-[10px] border border-lime-line bg-lime font-extrabold">＋ 이 날짜에 입력</Link>
          <form action={setDayClosed}>
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="value" value={closed ? "0" : "1"} />
            <input type="hidden" name="back" value={`/calendar?date=${date}`} />
            <button className="min-h-11 w-full rounded-[10px] border border-line bg-card font-extrabold">{closed ? "마감 취소" : "이날 0원 마감"}</button>
          </form>
        </div>
      </section>
    </main>
    </SwipeMonth>
  );
}
