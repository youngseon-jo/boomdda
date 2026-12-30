import { isDate } from "./ledger";

export type PhotoRow = {
  sourceRef: string;
  date: string | null;
  raw: string;
  amount: number | null;
  card: string;
  canceled?: true;
  needsReview?: "incoming" | "transfer" | "unknown";
  duplicate?: boolean;
  yearInferred?: true;
  visiblePlus?: true;
};

export function photoDuplicateKey(date: string | null, amount: number | null, name: string) {
  const normalized = name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  return date && amount !== null && normalized ? JSON.stringify([date, amount, normalized]) : null;
}

export function normalizePhotoRows(value: unknown, fallbackYear?: string): Omit<PhotoRow, "sourceRef">[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error("invalid rows");
  return value.map((row: Record<string, unknown>) => {
    if (!row || typeof row !== "object") throw new Error("invalid row");
    const canceled = row.kind === "cancellation";
    const review = row.kind === "incoming" || row.kind === "transfer" || row.kind === "unknown" ? row.kind : null;
    const amount = typeof row.amount === "number" && Number.isSafeInteger(row.amount) &&
      row.amount !== 0 && Math.abs(row.amount) <= 999_999_999 ? row.amount : null;
    const partial = typeof row.date === "string" ? /^(\d{2})-(\d{2})$/.exec(row.date) : null;
    const inferredDate = partial && fallbackYear ? `${fallbackYear}-${partial[1]}-${partial[2]}` : null;
    return {
      date: isDate(row.date) ? row.date : isDate(inferredDate) ? inferredDate : null,
      raw: typeof row.merchant === "string" ? row.merchant.trim().slice(0, 100) : "",
      amount: (canceled || review === "incoming") && amount !== null ? -Math.abs(amount) : amount,
      card: typeof row.card === "string" ? row.card.trim().slice(0, 50) : "",
      ...(canceled ? { canceled: true } : {}),
      ...(review ? { needsReview: review } : {}),
      ...(isDate(inferredDate) ? { yearInferred: true as const } : {}),
      ...(row.sign === "plus" ? { visiblePlus: true as const } : {}),
    };
  });
}

export function isPhotoIncome(row: { needsReview?: string; visiblePlus?: boolean }) {
  return row.needsReview === "incoming" || row.visiblePlus === true;
}

export function photoAuthMessage(message: unknown) {
  return typeof message === "string" && /\bexpired\b/i.test(message)
    ? "사진 판독용 API 키가 만료됐어요. 관리자에게 키 갱신을 요청해 주세요."
    : "사진 판독 연결을 확인해 주세요.";
}
