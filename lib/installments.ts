// 할부 회차 계산 (입력 화면 미리보기용). 실제 저장·집계는 DB 함수(add_installment / recalc_installment)가
// 같은 규칙으로 한다: 1회차 = 결제일, 2회차부터 = 다음 달들의 1일. 회차 금액 = 총액 ÷ 개월 수, 나머지는 1회차에.
import { addMonths, isDate } from "@/lib/ledger";

export type InstallmentMode = "monthly" | "lump";
export const INSTALLMENT_MONTHS = { min: 2, max: 24 } as const;

export type InstallmentRow = { no: number; date: string; amount: number; counted: number };

export function installmentSchedule(paidDate: string, total: number, months: number, mode: InstallmentMode): InstallmentRow[] {
  if (!isDate(paidDate) || !Number.isSafeInteger(total) || !Number.isInteger(months)) return [];
  if (months < INSTALLMENT_MONTHS.min || months > INSTALLMENT_MONTHS.max || total < months) return [];
  const per = Math.floor(total / months);
  const firstOfMonth = `${paidDate.slice(0, 8)}01`;
  return Array.from({ length: months }, (_, i) => {
    const amount = i === 0 ? per + (total % months) : per;
    const counted = mode === "monthly" ? amount : i === 0 ? total : 0;
    return { no: i + 1, date: i === 0 ? paidDate : addMonths(firstOfMonth, i), amount, counted };
  });
}

/** Card tag: "할부 3/6 · 매달" or "할부 3/6 · 일시 반영". */
export const installmentTag = (no: number, months: number, mode: InstallmentMode) =>
  `할부 ${no}/${months} · ${mode === "monthly" ? "매달" : "일시 반영"}`;
