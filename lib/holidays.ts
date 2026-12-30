// 달력 날짜 색: 토요일 파랑, 일요일·공휴일 빨강 (한국 달력 관례).
import { weekdayIndex } from "@/lib/ledger";

// shortcut: 2026–2027 공휴일(대체공휴일·선거일 포함)만 직접 적어 둠. 2028년 달력 쓰기 전에 추가할 것.
const KR_HOLIDAYS = new Set([
  // 2026
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-01", "2026-03-02", "2026-05-05",
  "2026-05-24", "2026-05-25", "2026-06-03", "2026-06-06", "2026-08-15", "2026-08-17", "2026-09-24",
  "2026-09-25", "2026-09-26", "2026-10-03", "2026-10-05", "2026-10-09", "2026-12-25",
  // 2027
  "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-05",
  "2027-05-13", "2027-06-06", "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16",
  "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27",
]);

export const isHoliday = (date: string) => KR_HOLIDAYS.has(date);

/** "red" = 일요일·공휴일, "sat" = 토요일(공휴일 아님), null = 평일. */
export function dayTone(date: string): "red" | "sat" | null {
  const w = weekdayIndex(date);
  if (w === 0 || isHoliday(date)) return "red";
  return w === 6 ? "sat" : null;
}

/** Tailwind text class for a date number or weekday header. */
export const toneClass = (tone: "red" | "sat" | null) => (tone === "red" ? "text-red" : tone === "sat" ? "text-sat" : "");
