import Link from "next/link";
import { notFound } from "next/navigation";
import {
  editEntry, installmentPartialCancel, partialCancel, revertInstallmentPartialCancel, revertPartialCancel, setCanceled,
  setInstallmentCanceled, setInstallmentFixed, setInstallmentMode, setInstallmentTrashed, setPlea, setTrashed,
} from "../../actions";
import { ENTRY_COLS, session, type Entry } from "@/lib/data";
import { addMonths, safePath, todayKst, won } from "@/lib/ledger";
import { ConvertInstallment } from "../convert-installment";
import { AmountInput } from "../amount-input";
import { FixedCheckbox, FixedScopeChoices, FixedKindSelect } from "@/components/fixed-scope-preview";

const field = "w-full rounded-[9px] border border-[#c9c5b8] bg-card p-2";
const btn = "min-h-11 rounded-[10px] border px-3 font-extrabold";

export default async function ManageEntry({ params, searchParams }: PageProps<"/entry/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await session();
  const { data } = await s.supabase.from("entries").select(ENTRY_COLS).eq("id", Number(id)).eq("user_id", s.userId).maybeSingle();
  if (!data) notFound();
  const e = data as unknown as Entry; // many-to-one embed is an object at runtime
  const mode = sp.mode === "plea" || sp.mode === "trash" || sp.mode === "cancel" ? sp.mode : "edit";
  const { data: cancels } = mode === "cancel" && !e.installment
    ? await s.supabase.from("entry_cancellations").select("id, amount").eq("entry_id", e.id).is("reverted_at", null)
    : { data: [] };
  const back = safePath(sp.back, `/?date=${e.date}`);
  // 할부로 바꿀 수 있는 일반 기록이면, 앞뒤 2년의 일반 기록을 대체 후보로 불러온다.
  const convertible = mode === "edit" && !e.installment_id && !e.canceled_at && !e.trashed_at && e.amount > 0 && e.review_status !== "pending";
  const { data: convertRows } = convertible
    ? await s.supabase.from("entries").select("id, date, name, amount").eq("user_id", s.userId)
      .is("installment_id", null).is("canceled_at", null).is("trashed_at", null).gt("amount", 0).neq("review_status", "pending")
      .gte("date", addMonths(e.date.slice(0, 7) + "-01", -24)).lte("date", addMonths(e.date.slice(0, 7) + "-01", 25))
      .order("date").limit(2000)
    : { data: [] };
  const convertRecords = (convertRows ?? []) as { id: number; date: string; name: string; amount: number }[];
  const entryUrl = (nextMode: string) => `/entry/${e.id}?${new URLSearchParams({ back, mode: nextMode })}`;
  const here = entryUrl(mode);
  const title = { plea: e.plea ? "변명 수정" : "변명하기", edit: "기록 수정", trash: "휴지통으로 보내기", cancel: "결제 취소 관리" }[mode];
  const hidden = (stay = true) => (
    <>
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="back" value={stay ? here : back} />
    </>
  );

  return (
    <main className="grid gap-5 pt-4">
      <div className="flex items-center gap-2">
        <Link href={back} aria-label="뒤로" className="grid size-10 place-items-center text-[27px] text-[#4d5e4b]">‹</Link>
        <h1 className="text-xl font-black">{title}</h1>
      </div>

      {(mode === "edit" || mode === "cancel") && <nav aria-label="기록 관리" className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1">
        {([["edit", "기록 수정"], ["cancel", "결제 취소 관리"]] as const).map(([nextMode, label]) => (
          <Link key={nextMode} href={entryUrl(nextMode)} aria-current={mode === nextMode ? "page" : undefined}
            className={`grid min-h-11 place-items-center rounded-lg px-2 text-center text-sm font-extrabold ${mode === nextMode ? "bg-card shadow-sm" : "text-muted"}`}>
            {label}
          </Link>
        ))}
      </nav>}

      <section className="rounded-[15px] border border-line bg-card p-3.5">
        <p className="flex justify-between font-black">
          <span className={e.canceled_at ? "text-muted line-through" : ""}>{e.name}</span>
          <span className="tabular-nums">{won(e.counted_amount)}</span>
        </p>
        <p className="text-xs text-muted">
          {e.date} · {e.installment ? `할부 ${e.installment_no}/${e.installment.months}회차 ${won(e.amount)}` : `원래 금액 ${won(e.amount)}`}
          {e.canceled_at && (e.installment ? " · 할부 취소" : " · 취소됨")}
          {e.edited_at && " · 수정됨"}
        </p>
      </section>

      {mode === "plea" && <form action={setPlea} className="grid gap-2">
        {hidden(false)}
        <label className="grid gap-1 font-bold">
          최후의 변명
          <input name="plea" defaultValue={e.plea ?? ""} maxLength={160} placeholder="할 말이 있다면 지금 하세요." className={field} />
        </label>
        <button className={`${btn} border-lime-line bg-lime`}>{e.plea ? "변명 수정" : "변명하기"}</button>
      </form>}

      {mode !== "plea" && (e.installment ? (() => {
        const p = e.installment;
        const iidInput = <input type="hidden" name="installment_id" value={e.installment_id!} />;
        const modeOpen = !e.canceled_at && p.paid_date.slice(0, 7) >= todayKst().slice(0, 7);
        return (
          <>
            {mode === "edit" && <form action={editEntry} className="grid gap-2">
              {hidden()}
              <h2 className="font-black">이름 수정</h2>
              <input type="hidden" name="amount" value={e.amount} />
              <input type="hidden" name="date" value={e.date} />
              <input type="hidden" name="is_fixed" value={e.fixed_kind ?? ""} />
              <input name="name" defaultValue={e.name} required maxLength={50} aria-label="항목" className={field} />
              <button className={`${btn} border-line bg-card`}>이름 저장</button>
              <p className="text-xs text-muted">이름은 모든 회차에 함께 바뀌어요.</p>
            </form>}

            {mode !== "trash" && <section className="grid gap-3 rounded-[15px] border border-line bg-card p-3.5">
              <h2 className="font-black">할부 관리</h2>
              <p className="text-sm">
                총 {won(p.total)} · {p.months}개월
                {p.canceled_amount > 0 && <span className="text-red"> · 부분 취소 {won(p.canceled_amount)}</span>}
                <span className="block text-xs text-muted">결제일 {p.paid_date} · 회차는 2회차부터 매달 1일</span>
              </p>

              {mode === "edit" && <><form action={setInstallmentMode} className="grid gap-1.5">
                {hidden()}{iidInput}
                <span className="text-sm font-bold">순위 반영 방식</span>
                <div className="grid grid-cols-2 gap-2">
                  {(["monthly", "lump"] as const).map((m) => (
                    <button key={m} name="mode" value={m} disabled={!modeOpen || p.mode === m}
                      className={`${btn} text-sm ${p.mode === m ? "border-lime-line bg-lime" : "border-line bg-card"} disabled:opacity-100`}>
                      {m === "monthly" ? "매달 나눠서" : "결제한 달에 한 번에"}
                    </button>
                  ))}
                </div>
                {!modeOpen && <p className="text-xs text-muted">{e.canceled_at ? "취소한 할부는 방식을 바꿀 수 없어요." : "결제한 달이 지나서 방식을 바꿀 수 없어요."}</p>}
              </form>

              {modeOpen && <form action={setInstallmentFixed} className="grid gap-2">
                {hidden()}{iidInput}
                <input type="hidden" name="entry_id" value={e.id} />
                <FixedKindSelect initial={e.fixed_kind} />
                <input type="hidden" name="name" value={e.name} />
                <input type="hidden" name="date" value={e.date} />
                <FixedScopeChoices date={e.date} fixed={true} />
                <button className={`${btn} w-full border-line bg-card text-sm`}>고정비 분류 저장 (모든 회차)</button>
              </form>}</>}

              {mode === "cancel" && <>{!e.canceled_at && (
                <form action={installmentPartialCancel} className="flex gap-2">
                  {hidden()}{iidInput}
                  <input name="amount" type="number" min={1} max={p.total - p.canceled_amount - p.months} required placeholder="부분 취소 금액" aria-label="할부 부분 취소 금액" className={field} />
                  <button className={`${btn} shrink-0 border-line bg-card`}>부분 취소</button>
                </form>
              )}
              {p.canceled_amount > 0 && (
                <form action={revertInstallmentPartialCancel} className="flex items-center justify-between text-sm">
                  {hidden()}{iidInput}
                  <span>부분 취소 {won(p.canceled_amount)} (남은 금액을 회차마다 다시 나눴어요)</span>
                  <button className="shrink-0 text-sm font-bold text-green underline">되돌리기</button>
                </form>
              )}

              <form action={setInstallmentCanceled}>
                {hidden()}{iidInput}
                <input type="hidden" name="value" value={e.canceled_at ? "0" : "1"} />
                <button className={`${btn} w-full border-line bg-card ${e.canceled_at ? "" : "text-red"}`}>{e.canceled_at ? "할부 취소 되돌리기" : "할부 전체 취소"}</button>
                {!e.canceled_at && <p className="mt-1 text-xs text-muted">지난 회차까지 모두 취소되고 취소선으로 남아요.</p>}
              </form></>}
            </section>}

            {mode === "trash" && <form action={setInstallmentTrashed} className="grid gap-1.5">
              {hidden(false)}{iidInput}
              <input type="hidden" name="value" value="1" />
              <button className={`${btn} w-full border-line bg-card text-red`}>모든 회차를 휴지통으로 보내기</button>
              <p className="text-xs text-muted">모든 회차가 휴지통으로 가요. 휴지통에서 한 번에 복원할 수 있어요.</p>
            </form>}
          </>
        );
      })() : (
        <>
      {mode === "edit" && <form action={editEntry} className="grid gap-2">
        {hidden()}
        <h2 className="font-black">수정</h2>
        <input name="name" defaultValue={e.name} required maxLength={50} aria-label="항목" className={field} />
        <AmountInput label="금액" initialAmount={e.amount} allowNegative={e.amount < 0} className={field} />
        <input name="date" type="date" defaultValue={e.date} required aria-label="날짜" className={field} />
        <FixedCheckbox initial={e.fixed_kind} date={e.date} />
        <button className={`${btn} border-line bg-card`}>수정 저장</button>
        <p className="text-xs text-muted">금액·날짜를 바꾸면 친구들에게 (수정됨)이 보여요.</p>
      </form>}

      {mode === "edit" && convertible && <ConvertInstallment back={back}
        source={{ id: e.id, date: e.date, name: e.name, amount: e.amount }} records={convertRecords} />}

      {mode === "cancel" && <section className="grid gap-2">
        <h2 className="font-black">취소</h2>
        {e.amount > 0 && <form action={partialCancel} className="flex gap-2">
          {hidden()}
          <input name="amount" type="number" min={1} max={e.amount} required placeholder="부분 취소 금액" aria-label="부분 취소 금액" className={field} />
          <button className={`${btn} shrink-0 border-line bg-card`}>부분 취소</button>
        </form>}
        {(cancels ?? []).map((c: { id: number; amount: number }) => (
          <form key={c.id} action={revertPartialCancel} className="flex items-center justify-between text-sm">
            <input type="hidden" name="cancel_id" value={c.id} />
            <input type="hidden" name="back" value={here} />
            <span>부분 취소 {won(c.amount)}</span>
            <button className="text-sm font-bold text-green underline">되돌리기</button>
          </form>
        ))}
        <form action={setCanceled}>
          {hidden()}
          <input type="hidden" name="value" value={e.canceled_at ? "0" : "1"} />
          <button className={`${btn} w-full border-line bg-card ${e.canceled_at ? "" : "text-red"}`}>{e.canceled_at ? "결제 취소 되돌리기" : "결제 전체 취소"}</button>
        </form>
      </section>}

      {mode === "trash" && <form action={setTrashed} className="grid gap-1.5">
        {hidden(false)}
        <input type="hidden" name="value" value="1" />
        <button className={`${btn} w-full border-line bg-card text-red`}>휴지통으로 보내기</button>
        <p className="text-xs text-muted">삭제한 기록은 설정의 휴지통에서 복원할 수 있어요.</p>
      </form>}
        </>
      ))}
    </main>
  );
}
