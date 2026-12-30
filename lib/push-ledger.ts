/** Reads one card alert. `cancel` = the alert reverses an earlier purchase (amount stays positive). */
export function parsePushPurchase(text: string) {
  if (/결제\s*예정|청구\s*(?:금액|예정)|이용\s*대금\s*명세서|결제\s*대금|출금\s*되었/.test(text)) return null;
  if (/환불|거절|실패|입금|받은\s*돈/.test(text)) return null;
  const cancel = /취소/.test(text);
  const label = /^(?:가맹점명?|이용\s*가맹점|사용처)\s*[:：]\s*/;
  const transaction = text.replace(/([+\-−])?\s*[₩￦]\s*([+\-−])?\s*([\d,]+)/g, " $1$2$3원")
    .split(/\r?\n|\s+\/\s+/).map((line) => line.trim().replace(/^(?:[•·*]\s*|-\s+(?=[가-힣A-Za-z]))/, ""))
    .filter((line) => line && !/^(?:누적|잔액|한도|합계|총)/.test(line));
  const marked = transaction.find((value) => label.test(value));
  const cardType = /신용|체크/.test(text) && (marked || /\d{1,2}[./]\d{1,2}\s+\d{1,2}:\d{2}/.test(text));
  if (!cancel && !/승인|결제|사용/.test(text) && !cardType) return null;
  const matches = transaction.flatMap((line, index) => [...line.matchAll(/(?:^|[\s:：])([+\-−]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+))\s*원(?!이?\s*(?:잔액|누적|합계|적립))/g)]
    .map((match) => ({ line, index, match })));
  if (matches.length !== 1) return null;
  const [{ line, index, match }] = matches;
  const [, sign, digits] = match;
  if (sign === "+" || (sign && !cancel)) return null;
  const amount = Number(digits.replaceAll(",", ""));
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 999_999_999) return null;
  const suffix = line.slice((match.index ?? 0) + match[0].length).trim()
    .replace(/^(?:(?:승인|결제|사용)\s*(?:완료|취소)?|일시불|\d+개월)(?=\s|,|$)\s*/, "")
    .replace(/\s*(?:일시불|\d+개월)?\s*,?\s*\d{1,2}[./]\d{1,2}\s+\d{1,2}:\d{2}$/, "")
    .replace(/\s*(?:승인|결제|사용)?\s*취소$|\s*(?:승인|결제|사용)$/, "").trim();
  const beforeAmount = line.slice(0, match.index).trim();
  let prefix = beforeAmount.match(/^(.+?)\s+(?:승인\s*(?:취소)?|결제|사용)$/)?.[1]
    .replace(/^.*?님\s*,\s*/, "") ??
    // Hyundai auto-pay: "자동납부 승인 홍*동님 예시통신 12월-**00-0000 12,340원" (masked contract number dropped)
    // Naver Pay: "예시상점에서 30,000원 결제되었습니다."
    beforeAmount.match(/^(.+?)에서$/)?.[1] ??
    (/자동\s*납부/.test(text) ? beforeAmount.match(/님\s+(.+?)(?:[-\s]*\*[-*\d]*)?$/)?.[1] : undefined) ?? "";
  const issuer = index > 0 ? transaction[0].match(/^([^\s]+)카드$/)?.[1] : undefined;
  if (issuer && prefix.startsWith(`${issuer} `)) prefix = prefix.slice(issuer.length).trim();
  // Toss: "MG+ S 하나카드 • 티머니GO(일시불)" — the shop is after the card name.
  const next = transaction[index + 1]?.split(/\s+[•·]\s+/).pop()?.replace(/\((?:일시불|\d+개월)\)$/, "");
  const merchant = [marked?.replace(label, ""), suffix, prefix, next]
    .find((candidate) => candidate && candidate.length <= 100 &&
      !/^(?:카드|금액|입니다[.]?)$|\d{1,2}:\d{2}|승인|결제|취소|할부|일시불|\d+\s*원/.test(candidate))
    ?.replace(/^(.+?)\s+\1$/, "$1");
  return merchant && merchant.length <= 50 ? { amount, merchant, cancel } : null;
}
/** Bank withdrawals can be purchases or transfers, so they always require review. */
export function parseBankWithdrawal(text: string) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const index = lines.findIndex((line) => /^출금(?:\s|$)/.test(line));
  if (index < 0 || lines.some((line) => /^입금\s*[₩￦+\d]|^출금\s*(?:예정|실패|취소)/.test(line))) return null;
  const inline = lines[index].replace(/^출금\s*/, "");
  const detail = inline || lines[index + 1]?.replace(/^출금\s*/, "") || "";
  const match = /^([\d,]+)\s*원(?:\s|$)(.*)$/.exec(detail);
  if (!match || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(match[1])) return null;
  const amount = Number(match[1].replaceAll(",", ""));
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 999_999_999) return null;
  const merchantLine = match[2] || lines[index + (inline ? 1 : 2)] || "";
  const name = merchantLine.split(/\s*\||\s+입출금\s*\(|\s+잔액/)[0].trim();
  const merchant = name && name.length <= 50 && !/잔액|^\d|\d{1,2}:\d{2}/.test(name) ? name : "은행 출금";
  return { amount, merchant };
}
/** Overseas approvals come in a foreign currency, so the user types the KRW amount in the inbox. */
export function parseOverseasApproval(text: string) {
  if (/취소|거절|실패/.test(text)) return null;
  const match = /해외\s*승인\s*([A-Z]{3})\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)(?!\d)/.exec(text);
  return match ? { label: `${match[1]} ${match[2]}` } : null;
}
