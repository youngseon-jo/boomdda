"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { INSTALLMENT_MONTHS, installmentSchedule, type InstallmentMode } from "@/lib/installments";
import { matchInstallmentRecords, type ConvertCandidate } from "@/lib/installment-convert";
import { isDate, won } from "@/lib/ledger";
import { convertToInstallment } from "../actions";

const field = "w-full rounded-[9px] border border-[#c9c5b8] bg-card p-2";

function Submit() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="min-h-11 rounded-[10px] border border-lime-line bg-lime font-extrabold disabled:opacity-50">
    {pending ? "바꾸는 중…" : "할부로 바꾸기"}
  </button>;
}

/** 기록 수정 → 할부로 바꾸기. 디스코드에서 매달 적은 회차 기록들을 하나의 할부로 묶는다. */
export function ConvertInstallment({ source, records, back }: { source: ConvertCandidate; records: ConvertCandidate[]; back: string }) {
  const [paidDate, setPaidDate] = useState(source.date);
  const [months, setMonths] = useState(3);
  const [total, setTotal] = useState<number | null>(null); // null = follow amount × months
  const [mode, setMode] = useState<InstallmentMode>("monthly");
  const amount = total ?? source.amount * months;
  const matches = isDate(paidDate) ? matchInstallmentRecords(source, paidDate, months, records) : [];
  const schedule = installmentSchedule(paidDate, amount, months, mode);

  return (
    <details className="rounded-[15px] border border-line bg-card p-3.5">
      <summary className="cursor-pointer font-black">할부로 바꾸기</summary>
      <form action={convertToInstallment} className="mt-3 grid gap-2.5">
        <input type="hidden" name="id" value={source.id} />
        <input type="hidden" name="back" value={back} />
        <p className="text-xs text-muted">매달 따로 적어 둔 할부 기록을 하나의 할부로 묶어요. 1회차 기록에서 시작하면 편해요.</p>
        <label className="grid gap-1 text-sm font-bold">할부 이름
          <input name="name" defaultValue={source.name} required maxLength={50} className={field} />
        </label>
        <label className="grid gap-1 text-sm font-bold">첫 결제일
          <input name="date" type="date" value={paidDate} onChange={e => setPaidDate(e.target.value)} required className={field} />
        </label>
        <label className="grid gap-1 text-sm font-bold">개월 수
          <select name="months" value={months} onChange={e => setMonths(Number(e.target.value))} className={`${field} min-h-11`}>
            {Array.from({ length: INSTALLMENT_MONTHS.max - INSTALLMENT_MONTHS.min + 1 }, (_, i) => i + INSTALLMENT_MONTHS.min)
              .map(n => <option key={n} value={n}>{n}개월</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">총액
          <input name="total" inputMode="numeric" value={amount} onChange={e => {
            const n = Number(e.target.value.replace(/[,\s원]/g, ""));
            setTotal(Number.isSafeInteger(n) ? n : 0);
          }} required className={`${field} tabular-nums`} />
          <small className="font-normal text-muted">기본값은 이 기록 금액 × 개월 수예요.</small>
        </label>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1 text-sm font-bold">순위에 반영하는 방식</legend>
          {([["monthly", "매달 나눠서", "매달 회차 금액만 그 달 지출에 들어가요."], ["lump", "결제한 달에 한 번에", "총액을 결제한 달에 넣고, 다음 회차는 보여 주기만 해요."]] as const).map(([value, title, detail]) => (
            <label key={value} className="flex items-start gap-2">
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1" />
              <span><strong className="text-sm">{title}</strong><small className="block text-muted">{detail}</small></span>
            </label>
          ))}
        </fieldset>
        {schedule.length > 0
          ? <p className="text-sm tabular-nums">매달 {won(schedule[1].amount)}{schedule[0].amount !== schedule[1].amount && <span className="text-muted"> (첫 달 {won(schedule[0].amount)})</span>}
            <span className="block text-xs text-muted">{schedule[0].date} ~ {schedule.at(-1)!.date} · 2회차부터 매달 1일</span></p>
          : <p className="text-sm text-red">총액은 개월 수 이상이어야 해요.</p>}
        <fieldset className="grid gap-1.5 rounded-lg border border-line p-2.5">
          <legend className="px-1 text-sm font-bold">휴지통으로 옮길 기존 기록</legend>
          <p className="px-1 text-xs text-muted">이 기록은 함께 옮겨져요. 이름이 비슷한 기록은 미리 체크했고, 금액만 같은 기록은 직접 골라 주세요.</p>
          {matches.map(r => (
            <label key={`${r.id}-${paidDate}-${months}`} className="flex min-h-11 items-center gap-2 rounded-lg bg-soft px-2 py-1.5">
              <input type="checkbox" name="replace" value={r.id} defaultChecked={r.similar} className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{r.name}<small className="block text-muted">{r.date}{!r.similar && " · 금액이 같아요"}</small></span>
              <strong className="shrink-0 text-sm tabular-nums">{won(r.amount)}</strong>
            </label>
          ))}
          {!matches.length && <p className="px-1 text-sm text-muted">할부 기간에 비슷한 기록이 없어요.</p>}
        </fieldset>
        <p className="text-xs text-muted">옮긴 기록은 휴지통에서 되살릴 수 있어요. 지난 시즌 순위가 바뀌면 그룹원에게 알림이 가요.</p>
        <Submit />
      </form>
    </details>
  );
}
