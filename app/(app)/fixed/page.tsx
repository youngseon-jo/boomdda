import Link from "next/link";
import { addFixedEntry, classifyEntryAsFixed, removeFromFixed, reviewFixedKinds } from "../actions";
import { fixedKindLabel, type FixedRule } from "@/lib/fixed-kind";
import { FixedCostSettings } from "@/components/fixed-cost-settings";
import { loadMonth, pickDate } from "@/lib/data";
import { addMonths, isDate, monthGridDates, todayKst, won } from "@/lib/ledger";
import { FixedScopeChoices, FixedScopeForm } from "@/components/fixed-scope-preview";
import { DateWheel } from "@/components/date-wheel";
import { Chevron } from "@/components/chevron";
import { Avatar } from "@/components/avatar";
import { PROFILE_COLORS } from "@/lib/profile-colors";

const field = "w-full rounded-[9px] border border-[#c9c5b8] bg-card p-2";

/** Selected month's fixed costs: total, per-item payments, add / edit / un-mark (record stays in the ledger). */
export default async function FixedPage({ searchParams }: PageProps<"/fixed">) {
  const sp = await searchParams;
  const date = await pickDate(sp.date);
  const m = await loadMonth(date);
  const friends = m.members.filter((x) => x.userId !== m.userId);
  // 친구 고정비는 읽기만 (RLS: 같은 그룹이면 읽기 가능). 반칙 감시용.
  const friend = typeof sp.who === "string" ? friends.find((f) => f.userId === sp.who) : undefined;
  const viewer = friend?.userId ?? m.userId;
  const { data: fixedRows } = await m.supabase.from("fixed_costs").select("name,fixed_kind").eq("user_id", viewer).order("name");
  const fixedNames = (fixedRows ?? []) as FixedRule[];
  const picking = !friend && sp.pick === "1";
  const selectedDay = isDate(sp.day) && sp.day >= m.from && sp.day <= m.to ? sp.day : undefined;
  const result = picking ? await m.supabase.from("entries").select("id, name, counted_amount, date, installment_id")
    .eq("user_id", m.userId).is("fixed_kind", null).is("trashed_at", null).is("canceled_at", null)
    .gt("counted_amount", 0).gte("date", m.from).lte("date", m.to < todayKst() ? m.to : todayKst())
    .order("date", { ascending: true }).order("id", { ascending: false }) : null;
  const byDay = Object.groupBy(result?.data ?? [], (entry) => entry.date);
  const candidates = selectedDay ? byDay[selectedDay] ?? [] : [];
  const items = m.entries.filter((e) => e.user_id === viewer && e.fixed_kind);
  const currentMonth = date.slice(0, 7) === todayKst().slice(0, 7);
  const editableMonth = date.slice(0, 7) <= todayKst().slice(0, 7);
  const reviewNames = [...new Set([...items.map(e => e.name), ...(currentMonth ? fixedNames.map(rule => rule.name) : [])])].sort((a,b) => a.localeCompare(b, "ko"));
  const here = `/fixed?date=${date}`;
  const pickerUrl = (monthDate: string, day?: string) => `/fixed?${new URLSearchParams({ date: monthDate, pick: "1", ...(day ? { day } : {}) })}#pick-expense`;
  const monthUrl = (monthDate: string) => picking ? pickerUrl(monthDate) : `/fixed?${new URLSearchParams({ date: monthDate, ...(friend ? { who: friend.userId } : {}) })}`;
  const [y, mo] = date.split("-").map(Number);
  const expenseOptions = selectedDay && candidates.length ? (
    <>
      <h3 className="text-sm font-bold">{mo}월 {Number(selectedDay.slice(8))}일 지출</h3>
      <fieldset className="min-w-0 divide-y divide-line">
        <legend className="sr-only">고정비로 바꿀 지출 선택</legend>
        {candidates.map((entry) => (
          <label key={entry.id} className="flex min-h-12 cursor-pointer items-center gap-2 py-1.5">
            <input type="radio" name="id" value={entry.id} required className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words text-sm font-bold">{entry.name}
              <small className="block font-normal text-muted">{entry.date}{entry.installment_id ? " · 할부 전체 적용" : ""}</small>
            </span>
            <span className="shrink-0 text-sm font-bold tabular-nums">{won(entry.counted_amount)}</span>
          </label>
        ))}
      </fieldset>
    </>
  ) : null;

  return (
    <main className="pt-3">
      <nav aria-label="고정비 월 이동" className="mb-3 flex items-center justify-between gap-2">
        <h1 className="sr-only">{y}년 {mo}월 고정비</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 text-xl font-black">
          <DateWheel date={date} syncDay={picking} suffix="고정비" />
        </div>
        <div className="flex shrink-0 gap-1">
          <Link href={monthUrl(addMonths(m.from, -1))} aria-label="이전 달 고정비" className="grid size-10 place-items-center rounded-lg hover:bg-soft"><Chevron className="rotate-90 text-xl" /></Link>
          {m.to < todayKst() ? <Link href={monthUrl(addMonths(m.from, 1))} aria-label="다음 달 고정비" className="grid size-10 place-items-center rounded-lg hover:bg-soft"><Chevron className="-rotate-90 text-xl" /></Link> : <span className="size-10" />}
        </div>
      </nav>
      {friends.length > 0 && (
        <nav aria-label="누구 고정비 보기" className="-mx-1 mb-2 flex gap-3 overflow-x-auto px-1 pt-1 pb-2">
          {[m.members.find((x) => x.userId === m.userId), ...friends].filter((x) => x !== undefined).map((x) => {
            const picked = x.userId === viewer;
            return (
              <Link key={x.userId} href={x.userId === m.userId ? here : `/fixed?${new URLSearchParams({ date, who: x.userId })}`}
                scroll={false} aria-current={picked ? "true" : undefined}
                className={`flex w-14 shrink-0 flex-col items-center gap-1 ${picked ? "" : "opacity-45"}`}>
                <span className="rounded-full outline-2 outline-offset-2"
                  style={{ outlineColor: picked ? (x.profileColor ?? PROFILE_COLORS[0]) : "transparent" }}>
                  <Avatar url={x.avatarUrl} seed={x.userId} size="44px" />
                </span>
                <span className={`max-w-full truncate text-xs ${picked ? "font-extrabold" : "font-bold text-[#575e52]"}`}>{x.userId === m.userId ? "나" : x.nickname}</span>
              </Link>
            );
          })}
        </nav>
      )}
      <div className="mb-2 grid gap-0.5 rounded-[15px] border border-[#dbe3d3] bg-[#eef1e7] p-3.5">
        <span>{friend ? `${friend.nickname}의 ` : ""}이달 고정비 합계</span>
        <strong className="text-[27px] leading-tight tracking-[-0.06em] tabular-nums">{won(items.reduce((s, e) => s + e.counted_amount, 0))}</strong>
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-2">
          {(["survival", "choice"] as const).map(kind => <div key={kind} className={kind === "choice" ? "border-l border-line pl-3" : ""}>
            <strong data-fixed-kind={kind} className="fixed-kind-label inline-block rounded-full border px-2 py-0.5 text-sm">{fixedKindLabel(kind)}</strong>
            <strong className="block text-lg tabular-nums">{won(items.filter(e => e.fixed_kind === kind).reduce((sum, e) => sum + e.counted_amount, 0))}</strong>
            <small className="text-muted">{kind === "survival" ? "순위 제외" : "순위 포함"}</small>
          </div>)}
        </div>
      </div>
      <p className="px-1 text-xs text-muted">생존고정비는 월세·보험·공과금처럼 생활에 필요한 돈, 선택고정비는 OTT·멤버십처럼 선택해서 유지하는 돈이에요.</p>
      <div id="fixed-records" />
      {(["survival", "choice"] as const).map(kind => <section key={kind} className="mt-3 rounded-[13px] border border-line bg-card p-3">
        <h2 className="flex items-center justify-between font-extrabold"><span data-fixed-kind={kind} className="fixed-kind-label rounded-full border px-2 py-0.5">{fixedKindLabel(kind)}</span> <small className="text-xs font-normal text-muted">{kind === "survival" ? "순위 제외" : "순위 포함"}</small></h2>
        {items.filter(e => e.fixed_kind === kind).map((e) => {
        const index = items.findIndex(item => item.id === e.id);
        const neighbor = items[index + 1] ?? items[index - 1];
        return (
          <div id={`record-${e.id}`} key={e.id} className="flex min-h-[42px] scroll-mt-3 items-center gap-2 border-b border-line py-2">
            <div className="min-w-0 flex-1">
              <strong>{e.name}</strong>
              <small className="block text-xs text-muted">{e.date.slice(5)} · {won(e.counted_amount)}</small>
            </div>
            {!friend && editableMonth && <>
            <Link href={`/entry/${e.id}?back=${encodeURIComponent(here)}`} className="rounded-[10px] border border-line bg-card px-3 py-2 text-sm font-bold">수정</Link>
            <form action={removeFromFixed}>
              <input type="hidden" name="id" value={e.id} />
              <input type="hidden" name="back" value={`${here}#${neighbor ? `record-${neighbor.id}` : "fixed-records"}`} />
              <button className="rounded-[10px] border border-line bg-card px-3 py-2 text-sm font-bold">고정비에서 빼기</button>
            </form></>}
          </div>
        );
      })}
      {!items.some(e => e.fixed_kind === kind) && <p className="py-3 text-sm text-muted">기록된 항목이 없어요.</p>}
      </section>)}
      {friend ? (
        <section aria-labelledby="friend-fixed-names" className="mt-4 rounded-[13px] border border-line bg-card p-3">
          <h2 id="friend-fixed-names" className="font-extrabold">{friend.nickname}의 자동 고정비 이름</h2>
          <p className="mb-2 text-xs text-muted">이 이름으로 들어온 기록은 자동으로 고정비가 돼요. 보기만 할 수 있어요.</p>
          {fixedNames.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {fixedNames.map(({ name, fixed_kind }) => <li key={name} data-fixed-kind={fixed_kind} className="fixed-kind-label rounded-full border px-2.5 py-1 text-sm font-bold">{name} · {fixedKindLabel(fixed_kind)}</li>)}
            </ul>
          ) : <p className="text-sm text-muted">등록한 이름이 없어요.</p>}
        </section>
      ) : <>
      {editableMonth && reviewNames.length > 0 && <details className="mt-4 rounded-[13px] border border-line bg-card p-3">
        <summary className="cursor-pointer font-extrabold">기존 고정비 분류 확인</summary>
        <p className="my-2 text-xs text-muted">바꿀 항목만 선택하고 적용 범위를 골라 주세요. 할부는 모든 회차에 적용돼요.</p>
        <form action={reviewFixedKinds} className="grid gap-2">
          <input type="hidden" name="date" value={m.from} />
          <FixedScopeChoices date={m.from} scopes={["month", "all"]} defaultScope={currentMonth ? "all" : "month"} />
          {reviewNames.map(name => {
            const kind = (currentMonth ? fixedNames.find(rule => rule.name === name)?.fixed_kind : null) ?? items.find(e => e.name === name)?.fixed_kind ?? "survival";
            return <div key={name} className="flex items-center gap-2 border-b border-line py-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-bold"><input type="checkbox" name="review_name" value={name} className="size-4 shrink-0" />{name}</label>
              <select key={kind} name={`review-${name}`} defaultValue={kind} aria-label={`${name} 분류`} className="min-h-10 rounded-lg border border-line bg-card px-1 text-xs font-bold">
                <option value="survival">생존고정비</option><option value="choice">선택고정비</option>
              </select>
            </div>;
          })}
          <button className="min-h-11 rounded-lg border border-lime-line bg-lime font-bold">선택한 항목 분류 저장</button>
        </form>
      </details>}
      {editableMonth && !currentMonth && <p className="mt-3 text-sm text-muted">지난 시즌의 순위가 달라지면 그룹원에게 알림이 가요.</p>}
      {editableMonth && <div id="pick-expense" className="mt-4 rounded-[13px] border border-line bg-card p-3">
        {picking ? <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold">가계부에서 고르기</h2>
            <Link href={here} className="min-h-10 py-2 text-sm font-bold underline">닫기</Link>
          </div>
          <nav aria-label="달력 월 이동" className="mb-2 flex items-center justify-between">
            <Link href={pickerUrl(addMonths(m.from, -1))} aria-label="이전 달" className="grid size-10 place-items-center rounded-lg hover:bg-soft"><Chevron className="rotate-90 text-xl" /></Link>
            <strong className="text-sm tabular-nums">{y}년 {mo}월</strong>
            {m.to < todayKst() ? <Link href={pickerUrl(addMonths(m.from, 1))} aria-label="다음 달" className="grid size-10 place-items-center rounded-lg hover:bg-soft"><Chevron className="-rotate-90 text-xl" /></Link> : <span className="size-10" />}
          </nav>
          <div aria-label="지출 날짜 선택" className="mb-3 grid grid-cols-7 gap-0.5 text-center">
            {["일", "월", "화", "수", "목", "금", "토"].map((day) => <span key={day} className="py-1 text-xs font-semibold text-muted">{day}</span>)}
            {monthGridDates(date).map((day) => {
              const count = byDay[day]?.length ?? 0;
              const dayNumber = Number(day.slice(8));
              if (day < m.from || day > m.to) return <span key={day} className="min-h-11" />;
              return count ? (
                <Link key={day} href={pickerUrl(date, day)} aria-label={`${dayNumber}일 지출 ${count}건`}
                  aria-current={day === selectedDay ? "date" : undefined}
                  className="grid min-h-11 content-center rounded-lg border border-line bg-soft text-sm font-bold aria-[current=date]:border-lime-line aria-[current=date]:bg-lime">
                  {dayNumber}<small className="text-[10px] font-normal text-muted">{count}건</small>
                </Link>
              ) : <span key={day} className="grid min-h-11 place-items-center text-sm text-muted">{dayNumber}</span>;
            })}
          </div>
          {result?.error ? <p role="alert" className="text-sm text-red">지출 기록을 불러오지 못했어요.</p> : expenseOptions && selectedDay ? (
            <FixedScopeForm key={selectedDay} date={selectedDay} action={classifyEntryAsFixed} saveLabel="선택한 지출을 고정비로 등록">
              {expenseOptions}
            </FixedScopeForm>
          ) : <p className="py-2 text-sm text-muted">{Object.keys(byDay).length && !selectedDay ? "지출 건수가 표시된 날짜를 눌러 주세요." : "고정비로 바꿀 지출이 없어요."}</p>}
        </> : <Link href={pickerUrl(date)} className="flex min-h-10 items-center font-extrabold">가계부에서 고르기 <span aria-hidden className="ml-auto">›</span></Link>}
      </div>}
      {sp.done === "classified" && <p role="status" className="mt-2 text-sm font-bold text-green-deep">고정비로 등록했어요.</p>}
      {editableMonth && <details className="mt-4 rounded-[13px] border border-line bg-card p-3">
        <summary className="cursor-pointer font-extrabold">직접 입력</summary>
        <div className="mt-2.5">
          <FixedScopeForm date={date} action={addFixedEntry} saveLabel="저장">
            <input type="hidden" name="back" value={here} />
            <input name="name" required maxLength={50} placeholder="항목명 (예: 통신비)" aria-label="항목명" className={field} />
            <input name="amount" type="number" required min={1} placeholder="금액 (원)" aria-label="금액" className={field} />
            <input name="date" type="date" required defaultValue={date} aria-label="날짜" className={field} />
          </FixedScopeForm>
        </div>
      </details>}
      <div className="mt-4 rounded-[13px] border border-line bg-card">
        <FixedCostSettings names={fixedNames} />
      </div>
      <p className="mt-3 text-sm">
        &lsquo;고정비에서 빼기&rsquo;는 가계부 기록을 지우지 않고 일반 지출로 돌려요. 같은 이름 전체를 바꾸려면 &lsquo;수정&rsquo;에서 일반 지출을 선택하고 범위를 고르세요. 기록 자체를 지우려면 홈에서 &lsquo;기록 삭제&rsquo;를 쓰세요(<Link href="/trash" className="font-bold underline">휴지통</Link>에서 30일 동안 되돌릴 수 있어요).
      </p>
      </>}
    </main>
  );
}
