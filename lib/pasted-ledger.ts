import { addDays, isDate, todayKst } from "./ledger";

export function missingDayRanges(parsed: ReturnType<typeof parsePastedLedger>, today = todayKst()) {
  if (parsed.unread.length || parsed.rows.length < 2) return [];
  const dates = [...new Set(parsed.rows.map((row) => row.date))].sort();
  const yesterday = addDays(today, -1);
  const ranges = [];
  for (let i = 1; i < dates.length; i++) {
    const from = addDays(dates[i - 1], 1);
    const lastMissing = addDays(dates[i], -1);
    const to = lastMissing < yesterday ? lastMissing : yesterday;
    if (from > to) continue;
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    const requiresConfirmation = (Date.parse(lastMissing) - Date.parse(from)) / 86_400_000 + 1 >= 7;
    ranges.push({ from, to, days, requiresConfirmation });
  }
  return ranges;
}

export function addMissingDays(parsed: ReturnType<typeof parsePastedLedger>, today = todayKst(), confirmed: string[] = []) {
  const ranges = missingDayRanges(parsed, today);
  if (!ranges.length) return parsed;
  const approved = new Set(confirmed);
  const rows = [...parsed.rows];
  let line = Math.max(...parsed.rows.map((row) => row.line));
  for (const { from, to, requiresConfirmation } of ranges) {
    if (requiresConfirmation && !approved.has(from)) continue;
    for (let date = from; date <= to; date = addDays(date, 1)) {
      rows.push({ line: ++line, date, raw: "빵원", amount: 0, inferred: true });
    }
  }
  return { ...parsed, rows: rows.sort((a, b) => a.date.localeCompare(b.date)) };
}

export function parsePastedLedger(input: string, fallback: string) {
  let date = fallback;
  let plainItems = false; // after a bare "2026-12-11" line, items may skip the "- " bullet
  const rows: { line: number; date: string; raw: string; amount: number; inferred?: boolean }[] = [];
  const unread: number[] = [];
  for (const [index, source] of input.split(/\r?\n/).entries()) {
    const line = source.trim();
    if (!line || /^\x60\x60\x60\w*$/.test(line)) continue;
    if (source.includes("\t")) {
      const cells = source.split("\t").map((cell) => cell.trim());
      const [rowDate, raw, value] = cells;
      if (cells.length === 3 && rowDate === "날짜" && /^(?:내역|항목|항목 이름)$/.test(raw) && value === "금액") continue;
      const money = value?.match(/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+))\s*원?\s*(?:\\)?$/);
      const amount = money ? Number(money[1].replaceAll(",", "")) : NaN;
      if (cells.length === 3 && isDate(rowDate) && raw && Number.isSafeInteger(amount) && Math.abs(amount) <= 999_999_999) {
        rows.push({ line: index + 1, date: rowDate, raw, amount });
        continue;
      }
      if (/^(?:\d{4}-|날짜\t)/.test(line)) {
        unread.push(index + 1);
        continue;
      }
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(line)) {
      date = line;
      plainItems = true;
      if (!isDate(date)) unread.push(index + 1);
      continue;
    }
    // "2026-12-11 예시간식 2000": date, name, amount split by spaces (memo apps).
    const spaced = /^(\d{4}-\d{2}-\d{2})\s+(.+?)\s+([+-]?(?:\d{1,3}(?:,\d{3})+|\d+))\s*원?$/.exec(line);
    if (spaced) {
      const amount = Number(spaced[3].replaceAll(",", ""));
      if (isDate(spaced[1]) && Number.isSafeInteger(amount) && Math.abs(amount) <= 999_999_999 &&
          (amount !== 0 || /^빵원(?: 기록)?$/.test(spaced[2]))) {
        rows.push({ line: index + 1, date: spaced[1], raw: spaced[2], amount });
      } else unread.push(index + 1);
      continue;
    }
    const headerLine = line.startsWith("**") ? line.slice(2).replace("**", "") : line;
    const header = /^(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일(?=\s|[|ㅣ｜(]|$)/.exec(headerLine);
    if (header) {
      const monthDay = `${header[2].padStart(2, "0")}-${header[3].padStart(2, "0")}`;
      // No year: the latest such date not after the base day ("12월 30일" pasted in January is last year).
      const year = Number(fallback.slice(0, 4));
      plainItems = false;
      date = header[1] ? `${header[1]}-${monthDay}` : `${monthDay > fallback.slice(5) ? year - 1 : year}-${monthDay}`;
      if (!isDate(date)) unread.push(index + 1);
      continue;
    }
    if (/^(?:[-•]\s*)?(?:월별|주간|일별|일)\s*(?:순?지출|합계)/.test(line)) continue;
    const tail = /(.+?)\s+([+-]?(?:\d{1,3}(?:,\d{3})+|\d+))\s*원?(?:\s*·\s*기록번호\s*\d+)?$/.source;
    const item = new RegExp(`^${plainItems ? "(?:[-•]\\s+)?" : "[-•]\\s+"}${tail}`).exec(line);
    const amount = item ? Number(item[2].replaceAll(",", "")) : NaN;
    if (!item || !isDate(date) || !Number.isSafeInteger(amount) || Math.abs(amount) > 999_999_999 ||
        (amount === 0 && !/^빵원(?: 기록)?$/.test(item[1]))) {
      unread.push(index + 1);
      continue;
    }
    rows.push({ line: index + 1, date, raw: item[1], amount });
  }
  return { rows, unread };
}
