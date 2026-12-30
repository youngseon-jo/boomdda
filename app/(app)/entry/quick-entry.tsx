"use client";
import { type FixedRule } from "@/lib/fixed-kind";

import { useRef, useState, useTransition } from "react";
import { Chevron } from "@/components/chevron";
import { ActionResult } from "@/components/action-result";
import { INSTALLMENT_MONTHS, installmentSchedule, type InstallmentMode } from "@/lib/installments";
import { won } from "@/lib/ledger";
import { saveQuickEntry } from "../actions";
import { EntryNameFields } from "./entry-name-fields";

export function QuickEntry({ date, aliases, fixedNames }: {
  date: string;
  aliases: { raw_merchant: string; name: string }[];
  fixedNames: FixedRule[];
}) {
  const [entryDate, setEntryDate] = useState(date);
  const [saved, setSaved] = useState(0);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const [installment, setInstallment] = useState(false);
  const [months, setMonths] = useState(3);
  const [mode, setMode] = useState<InstallmentMode>("monthly");
  const [draft, setDraft] = useState({ amount: 0, date });

  const schedule = installment ? installmentSchedule(draft.date, draft.amount, months, mode) : [];
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

  return (
    <div className="grid gap-3">
      <form
        onInput={(event) => {
          const form = new FormData(event.currentTarget);
          const amount = Number(String(form.get("amount") ?? "").replace(/[,\s원]/g, ""));
          setDraft({ amount: Number.isSafeInteger(amount) ? amount : 0, date: String(form.get("date") ?? "") });
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setMessage("");
          startTransition(async () => {
            try {
              const result = await saveQuickEntry(form);
              if (result.date) {
                setEntryDate(result.date);
                setSaved((previous) => previous + 1);
                setInstallment(false);
              }
              setMessage(result.message);
            } catch {
              setMessage("저장 결과를 확인하지 못했어요. 내 기록을 먼저 확인해 주세요.");
            }
          });
        }}
      >
        <fieldset key={saved} disabled={pending} className="grid min-w-0 gap-2.5">
          <EntryNameFields fixedNames={fixedNames} aliases={aliases} initialDate={entryDate} required />

          <label className="flex min-h-11 items-center gap-2 font-bold">
            <input type="checkbox" name="installment" checked={installment} onChange={(e) => setInstallment(e.target.checked)} />
            할부로 결제했어요
          </label>

          {installment && (
            <div className="grid gap-2.5 rounded-[10px] border border-line bg-soft p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">개월 수</span>
                <input type="hidden" name="months" value={months} />
                <MonthsWheel value={months} onChange={setMonths} />
              </div>
              <fieldset className="grid gap-1.5">
                <legend className="mb-1 font-bold">순위에 반영하는 방식</legend>
                <label className="flex items-start gap-2">
                  <input type="radio" name="mode" value="monthly" checked={mode === "monthly"} onChange={() => setMode("monthly")} className="mt-1" />
                  <span><strong>매달 나눠서</strong> <small className="block text-muted">매달 회차 금액만 그 달 지출에 들어가요.</small></span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="mode" value="lump" checked={mode === "lump"} onChange={() => setMode("lump")} className="mt-1" />
                  <span><strong>결제한 달에 한 번에</strong> <small className="block text-muted">총액을 결제한 달에 넣고, 다음 회차는 보여 주기만 해요.</small></span>
                </label>
              </fieldset>
              {schedule.length > 0 ? (
                <p className="text-sm">
                  <strong className="tabular-nums">매달 {won(schedule[1].amount)}</strong>
                  {schedule[0].amount !== schedule[1].amount && <span className="text-muted"> (첫 달 {won(schedule[0].amount)})</span>}
                  <span className="block text-muted tabular-nums">
                    {schedule.slice(0, 4).map((r) => md(r.date)).join(", ")}
                    {schedule.length > 4 ? ` … ${md(schedule.at(-1)!.date)}` : ""}
                  </span>
                </p>
              ) : (
                <p className="text-sm text-muted">금액과 날짜를 넣으면 회차를 미리 보여 드려요.</p>
              )}
            </div>
          )}

          <button className="mt-1 min-h-11 rounded-[10px] border border-lime-line bg-lime font-extrabold">
            {pending ? "저장 중…" : installment ? `할부 ${months}개월 저장` : "지출 저장"}
          </button>
        </fieldset>
      </form>
      <ActionResult message={message} />
    </div>
  );
}

const ROW = 44;
const MONTH_CHOICES = Array.from({ length: INSTALLMENT_MONTHS.max - INSTALLMENT_MONTHS.min + 1 }, (_, i) => i + INSTALLMENT_MONTHS.min);

/** 개월 수 스크롤 바퀴 (날짜 바퀴와 같은 모양). 기기 기본 <select>는 안드로이드 앱(웹뷰)에서 안 열릴 때가 있다. */
function MonthsWheel({ value, onChange }: { value: number; onChange: (months: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(value);

  function open() {
    setDraft(value);
    dialog.current?.showModal();
    if (column.current) column.current.scrollTop = MONTH_CHOICES.indexOf(value) * ROW;
  }

  return (
    <>
      <button type="button" onClick={open} aria-label={`개월 수 선택, ${value}개월`}
        className="flex min-h-11 items-center gap-1 rounded-[9px] border border-line bg-card px-3 text-lg font-extrabold tabular-nums">
        {value}개월 <Chevron className="text-[16px]" />
      </button>
      <dialog ref={dialog} aria-labelledby="months-wheel-title"
        className="mx-auto mt-auto mb-0 w-full max-w-[640px] rounded-t-[23px] bg-card px-[17px] pt-3.5 pb-[max(18px,env(safe-area-inset-bottom))] text-ink">
        <h2 id="months-wheel-title" className="mb-2 text-base font-bold">할부 개월 수</h2>
        <div className="relative isolate">
          <span aria-hidden className="absolute inset-x-0 top-[88px] -z-10 h-11 rounded-[10px] bg-chip-on" />
          <div ref={column} tabIndex={0} aria-label="개월 수"
            onScroll={(e) => setDraft(MONTH_CHOICES[Math.max(0, Math.min(MONTH_CHOICES.length - 1, Math.round(e.currentTarget.scrollTop / ROW)))])}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              e.currentTarget.scrollTop += e.key === "ArrowUp" ? -ROW : ROW;
            }}
            className="h-[220px] snap-y snap-mandatory overflow-y-auto overscroll-contain py-[88px] text-center [scrollbar-width:none]">
            {MONTH_CHOICES.map((n) => (
              <button key={n} type="button" aria-pressed={draft === n}
                onClick={(e) => { e.currentTarget.parentElement!.scrollTop = MONTH_CHOICES.indexOf(n) * ROW; setDraft(n); }}
                className={`block h-11 w-full snap-center ${draft === n ? "text-xl font-extrabold text-green-deep" : "text-[17px] text-muted"}`}>
                {n}개월
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-[10px] border border-line bg-card font-extrabold">취소</button>
          <button type="button" onClick={() => { onChange(draft); dialog.current?.close(); }}
            className="min-h-11 rounded-[10px] border border-green-deep bg-[#334933] font-extrabold text-card">확인</button>
        </div>
      </dialog>
    </>
  );
}
