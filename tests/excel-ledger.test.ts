import { Workbook } from "exceljs";
import { expect, it } from "vitest";
import { excelLedgerText } from "../lib/excel-ledger";
import { parsePastedLedger } from "../lib/pasted-ledger";

it.each(["날짜", "일자"])("reads an xlsx workbook with the %s header", async (dateHeader) => {
  const original = new Workbook();
  const sheet = original.addWorksheet("가계부");
  sheet.addRows([
    [dateHeader, "내역", "금액"],
    [new Date("2026-05-01T00:00:00Z"), "커피", 4500],
    ["2026-05-02", "빵원", 0],
    ["2026-05-03", "환불", "-1,000"],
  ]);
  const reopened = new Workbook();
  await reopened.xlsx.load(await original.xlsx.writeBuffer());
  expect(parsePastedLedger(excelLedgerText(reopened), "2026-11-01").rows)
    .toMatchObject([
      { date: "2026-05-01", raw: "커피", amount: 4500 },
      { date: "2026-05-02", raw: "빵원", amount: 0 },
      { date: "2026-05-03", raw: "환불", amount: -1000 },
    ]);
});

it("reports the sheet row when an amount is missing", () => {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("가계부");
  sheet.addRows([["날짜", "내역", "금액"], ["2026-05-01", "커피"]]);
  expect(() => excelLedgerText(workbook)).toThrow("2행");
});
