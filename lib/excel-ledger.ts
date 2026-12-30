import type { Workbook } from "exceljs";
import { isDate } from "./ledger";

export function excelLedgerText(workbook: Workbook) {
  if (workbook.worksheets.length !== 1) throw new Error("시트가 하나인 가계부 파일을 선택해 주세요.");
  const sheet = workbook.worksheets[0];
  const headers = [1, 2, 3].map((column) => sheet.getCell(1, column).text.trim());
  const [dateHeader, nameHeader, amountHeader] = headers;
  if (!(dateHeader === "날짜" || dateHeader === "일자") || nameHeader !== "내역" || amountHeader !== "금액") {
    throw new Error("첫 줄에 일자(또는 날짜), 내역, 금액이 순서대로 있어야 해요.");
  }

  const lines: string[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const value = row.getCell(1).value;
    const date = value instanceof Date && Number.isFinite(value.getTime())
      ? value.toISOString().slice(0, 10)
      : row.getCell(1).text.trim();
    const name = row.getCell(2).text.trim();
    const amountText = row.getCell(3).text.trim();
    if (!date && !name && !amountText) return;
    const amount = Number(amountText.replaceAll(",", ""));
    if (!isDate(date) || !name || name.length > 50 || /[\t\r\n]/.test(name) ||
        !/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(amountText) ||
        !Number.isSafeInteger(amount) || Math.abs(amount) > 999_999_999) {
      throw new Error(`${index}행의 날짜, 내역, 금액을 확인해 주세요.`);
    }
    lines.push(`${date}\t${name}\t${amount}`);
  });
  if (!lines.length) throw new Error("읽을 수 있는 항목이 없어요.");
  return lines.join("\n");
}
