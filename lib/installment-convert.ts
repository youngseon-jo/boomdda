// 일반 기록 → 할부 전환: 할부 기간 안에서 대체할 기존 회차 기록 후보를 고른다.
// 디스코드 이관 기록은 "노트북 할부 3/10"처럼 이름에 회차가 붙어 있어 이름이 조금씩 다르다.
import { addMonths } from "@/lib/ledger";

export type ConvertCandidate = { id: number; date: string; name: string; amount: number };
export type ConvertMatch = ConvertCandidate & { similar: boolean };

/** Strips round markers ("3/10", "3회차", "10개월"), the word 할부, brackets, spaces and punctuation. */
export function installmentNameKey(name: string) {
  return name.toLowerCase()
    .replace(/\d+\s*\/\s*\d+/g, "")
    .replace(/\d+\s*(회차|회|개월|차)/g, "")
    .replace(/할부/g, "")
    .replace(/[\s()[\]{}<>.,·\-_~!?#*'"]/g, "");
}

export function similarInstallmentName(a: string, b: string) {
  const x = installmentNameKey(a), y = installmentNameKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x));
}

/** Months covered by an installment that starts on paidDate: from its month start to the last round's month end. */
export function installmentPeriod(paidDate: string, months: number) {
  const from = `${paidDate.slice(0, 7)}-01`;
  const lastStart = addMonths(from, months - 1);
  const [y, m] = lastStart.split("-").map(Number);
  const to = `${lastStart.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  return { from, to };
}

/** Records in the period with a similar name (checked by default) or the same amount (shown unchecked). */
export function matchInstallmentRecords(source: ConvertCandidate, paidDate: string, months: number, records: ConvertCandidate[]): ConvertMatch[] {
  const { from, to } = installmentPeriod(paidDate, months);
  return records
    .filter(r => r.id !== source.id && r.date >= from && r.date <= to)
    .map(r => ({ ...r, similar: similarInstallmentName(source.name, r.name) }))
    .filter(r => r.similar || r.amount === source.amount)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}
