import Link from "next/link";
import { DateWheel } from "@/components/date-wheel";
import { loadMonth, pickDate } from "@/lib/data";
import { WEEKDAYS, addMonths, todayKst, totalWeekRange, weekSums, weekdayIndex, won } from "@/lib/ledger";

/** 내 기록: the selected month's full timeline, from the 1st, fixed costs marked. */
export default async function MyTimeline({ searchParams }: PageProps<"/me">) {
  const sp = await searchParams;
  const date = await pickDate(sp.date);
  const m = await loadMonth(date);
  const mine = m.entries.filter((e) => e.user_id === m.userId);
  const days = [...new Set(mine.map((e) => e.date))].sort(); // 1일부터
  const total = mine.reduce((s, e) => s + e.counted_amount, 0);
  const variable = mine.filter((e) => !e.is_fixed).reduce((s, e) => s + e.counted_amount, 0);
  // 주간 합계는 월~일. 달 경계 주는 지난달·다음 달 날짜도 함께 센다.
  const span = { from: totalWeekRange(m.from).from, to: totalWeekRange(m.to).to };
  const today = todayKst();
  const { data: weekRows, error: weekError } = await m.supabase.from("entries").select("date, counted_amount, is_fixed")
    .eq("user_id", m.userId).is("trashed_at", null).gte("date", span.from).lte("date", span.to < today ? span.to : today);
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  return (
    <main className="pt-3">
      <h1 className="mb-2.5 text-xl font-black">내 기록</h1>
      <div className="grid grid-cols-[44px_1fr_44px] items-center rounded-[14px] bg-hero px-1 py-1.5 text-center text-hero-ink">
        <Link href={`/me?date=${addMonths(date, -1)}`} aria-label="이전 달" className="grid h-11 place-items-center text-[25px]">‹</Link>
        <div className="grid justify-items-center">
          <DateWheel date={date} className="text-[19px]" />
          <small className="flex flex-wrap justify-center gap-x-2 text-[11px] text-lime tabular-nums"><span>전체 지출 {won(total)}</span><span aria-hidden className="opacity-60">/</span><span>경쟁지출 {won(variable)}</span><span aria-hidden className="opacity-60">·</span><span>{mine.length}건</span></small>
        </div>
        <Link href={`/me?date=${addMonths(date, 1)}`} aria-label="다음 달" className="grid h-11 place-items-center text-[25px]">›</Link>
      </div>
      <div className="mt-3">
        {weekError && <p className="mb-2 text-xs text-muted">주간 합계를 불러오지 못했어요.</p>}
        {days.map((d, i) => {
          const es = mine.filter((e) => e.date === d);
          const week = totalWeekRange(d);
          // 주간 합계는 그 주 마지막 기록 날짜 아래에.
          const weekEnds = i === days.length - 1 || totalWeekRange(days[i + 1]).from !== week.from;
          const sums = weekEnds && weekRows ? weekSums(weekRows, week.from) : null;
          return (
            <div key={d}>
            <section aria-label={d} className="relative ml-1.5 border-l border-[#d4dacd] pb-4 pl-3.5 before:absolute before:top-2.5 before:-left-1 before:size-[7px] before:rounded-full before:bg-[#52714e]">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="mb-1.5 text-sm font-black">
                  {Number(d.slice(5, 7))}월 {Number(d.slice(8))}일 <small className="text-[10px] font-medium text-muted">{WEEKDAYS[weekdayIndex(d)]}요일</small>
                </h2>
                <strong className="text-[13px] whitespace-nowrap tabular-nums">{won(es.reduce((s, e) => s + e.counted_amount, 0))}</strong>
              </div>
              <div className="rounded-[11px] border border-line bg-card px-2.5">
                {es.map((e) => (
                  <Link key={e.id} href={`/entry/${e.id}?back=${encodeURIComponent(`/me?date=${date}`)}`} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 border-b border-line py-2 text-sm last:border-0">
                    <span className={`min-w-0 flex-1 basis-24 [overflow-wrap:anywhere] ${e.canceled_at ? "text-muted line-through" : ""}`}>
                      {e.name}{e.installment && ` (${e.installment_no}/${e.installment.months})`}
                      {e.installment && <small className="ml-1 rounded-[9px] bg-soft px-1.5 py-0.5 text-[9px] text-[#4a6245]">{e.installment.mode === "monthly" ? "할부 · 매달" : "할부 · 일시 반영"}</small>}
                      {e.fixed_kind && <small data-fixed-kind={e.fixed_kind} className="fixed-kind-label ml-1 rounded-[9px] border px-1.5 py-0.5 text-[9px]">{e.is_fixed ? "생존고정비" : "선택고정비"}</small>}
                    </span>
                    <strong className="ml-auto shrink-0 whitespace-nowrap tabular-nums">{won(e.counted_amount)}</strong>
                  </Link>
                ))}
              </div>
            </section>
            {sums && (
              <div className="mb-5 -mt-1 flex flex-wrap items-baseline justify-between gap-x-2 rounded-[10px] bg-chip-on px-3 py-2 text-[#263b25]">
                <strong className="text-sm">{md(week.from)}(월)~{md(week.to)}(일) 주간</strong>
                <span className="ml-auto text-xs font-bold tabular-nums">전체 {won(sums.total)} <span aria-hidden className="opacity-60">/</span> 경쟁 {won(sums.variable)}</span>
              </div>
            )}
            </div>
          );
        })}
        {!days.length && <p className="py-3.5 text-muted">이달에 기록된 지출이 없어요.</p>}
      </div>
    </main>
  );
}
