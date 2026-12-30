import { expect, it } from "vitest";
import { parseBankWithdrawal, parsePushPurchase } from "../lib/push-ledger";

it("reads bank withdrawals without using account names or balances", () => {
  const withdrawal = { amount: 20000, merchant: "예시쇼핑" };
  expect(parseBankWithdrawal("케이뱅크\n출금 20,000원\n예시쇼핑 | 예시통장(0000)")).toEqual(withdrawal);
  expect(parseBankWithdrawal("[우체국 입출금알림]\n12/01 09:00\n출금 20,000원 예시쇼핑\n000******000잔액 50,000원")).toEqual(withdrawal);
  expect(parseBankWithdrawal("출금\n100,000원 예시이름 입출금(0000)\n12.01 09:00 잔액 200,000원"))
    .toEqual({ amount: 100000, merchant: "예시이름" });
  expect(parseBankWithdrawal("케이뱅크\n입금 10원\n체크카드 사용 리워드")).toBeNull();
});

it("reads Hyundai approval and cancellation with the merchant before the amount", () => {
  for (const [status, cancel] of [["승인", false], ["승인취소", true]] as const) {
    expect(parsePushPurchase(`현대카드\n테스트 님, 현대 예시몰 ${status} 15,000원 일시불, 12/01 9:00`))
      .toEqual({ merchant: "예시몰", amount: 15000, cancel });
  }
});

it("reads Wallet won notation and card usage notices", () => {
  const purchase = { merchant: "예시쇼핑", amount: 30000, cancel: false };
  expect(parsePushPurchase("₩30,000 결제 완료\n예시쇼핑 예시쇼핑")).toEqual(purchase);
  expect(parsePushPurchase("카드 사용\n30,000원 예시쇼핑")).toEqual(purchase);
  expect(parsePushPurchase("새 결제 앱\n예시쇼핑 사용 ₩30,000")).toEqual(purchase);
});

it("ignores upcoming billing notices that contain an amount", () => {
  expect(parsePushPurchase("예시카드 결제예정금액\n12월 14일 결제예정금액은 123,456원 입니다.")).toBeNull();
  expect(parsePushPurchase("카드 결제 예정\n123,456원 예시 상점")).toBeNull();
});

it("uses credit and debit card wording with transaction details", () => {
  expect(parsePushPurchase("신용\n12/01 09:00 30,000원 예시쇼핑"))
    .toEqual({ merchant: "예시쇼핑", amount: 30000, cancel: false });
  expect(parsePushPurchase("체크카드\n가맹점: 예시쇼핑\n30,000원"))
    .toEqual({ merchant: "예시쇼핑", amount: 30000, cancel: false });
  expect(parsePushPurchase("체크카드\n50,000원 한도 안내")).toBeNull();
});

it("reads one explicit approval, including a labeled merchant", () => {
  expect(parsePushPurchase("카드 승인\n가맹점: 예시 식당\n금액: 15,500원\n누적 200,000원"))
    .toEqual({ merchant: "예시 식당", amount: 15500, cancel: false });
  expect(parsePushPurchase("결제 완료\n6,500원 예시 카페"))
    .toEqual({ merchant: "예시 카페", amount: 6500, cancel: false });
});

it("marks cancellations instead of counting them as spending", () => {
  expect(parsePushPurchase("카드 승인 취소\n5,000원 예시 카페"))
    .toEqual({ merchant: "예시 카페", amount: 5000, cancel: true });
  expect(parsePushPurchase("(취소) 12,300원\n예시상점 / 신용(일시불,1*2*) / 12.01 09:10 / 누적이용금액 443,700원"))
    .toEqual({ merchant: "예시상점", amount: 12300, cancel: true });
  expect(parsePushPurchase("하나Pay\n(결제취소) -12,300원\n(주)예시상점 / 신용(일시불,1*2*) / 12.01 09:10 / 누적이용금액 431,400원"))
    .toEqual({ merchant: "(주)예시상점", amount: 12300, cancel: true });
  expect(parsePushPurchase("KB Pay\n[KB Pay 사용 알림] 신용 1234 12/01 09:10 9,900원 예시상점 승인취소"))
    .toEqual({ merchant: "예시상점", amount: 9900, cancel: true });
});

it("ignores deposits, refunds and ambiguous amounts", () => {
  expect(parsePushPurchase("입금 완료\n5,000원 예시 카페")).toBeNull();
  expect(parsePushPurchase("환불 완료\n5,000원 예시 카페")).toBeNull();
  expect(parsePushPurchase("카드 결제\n5,000원\n8,000원 예시 카페")).toBeNull();
});

it("only accepts a negative amount as an explicit cancellation and ignores positive signs", () => {
  expect(parsePushPurchase("카드 사용\n-12,300원 예시 카페")).toBeNull();
  expect(parsePushPurchase("카드 사용\n+12,300원 예시 카페")).toBeNull();
  expect(parsePushPurchase("카드 사용\n₩+12,300 예시 카페")).toBeNull();
  expect(parsePushPurchase("승인취소\n−₩12,300 예시 카페"))
    .toEqual({ amount: 12300, merchant: "예시 카페", cancel: true });
});

it("reads a title line plus a slash-separated body (Hana card style)", () => {
  expect(parsePushPurchase("(결제) 12,300원\n예시상점 / 신용(일시불,1*2*) / 12.01 09:00 / 누적이용금액 456,000원"))
    .toEqual({ merchant: "예시상점", amount: 12300, cancel: false });
  expect(parsePushPurchase("[예시카드] 결제 포인트 적립(예정)\n- 기본서비스 1.0% 혜택으로 120P가 적립될 예정이에요.")).toBeNull();
});

it("strips the trailing status word (KB Pay style)", () => {
  expect(parsePushPurchase("KB Pay\n[KB Pay 사용 알림] 신용 1234 12/01 09:00 9,900원 예시상점 승인"))
    .toEqual({ merchant: "예시상점", amount: 9900, cancel: false });
});

it("reads bulleted fields with a labeled merchant (Shinhan style)", () => {
  expect(parsePushPurchase("[예시카드]\n[예시카드(1234)승인] 홍*동\n- 승인금액: 22,000원(일시불)\n- 승인일시: 12/01 09:00\n- 가맹점명: 예시페이\n- 누적금액: 100,000원\n[예시카드 1588-0000]"))
    .toEqual({ merchant: "예시페이", amount: 22000, cancel: false });
});

it("reads Hyundai auto-pay approvals", () => {
  expect(parsePushPurchase("현대카드\n자동납부 승인 테*트님 예시통신 12월-**03-0000 12,340원"))
    .toEqual({ amount: 12340, merchant: "예시통신 12월", cancel: false });
});

it("reads Toss payment alerts with the card on the next line", () => {
  expect(parsePushPurchase("9,900원 결제 완료\n예시 하나카드 • 예시교통(일시불)\n보너스 포인트 적립 가능"))
    .toEqual({ amount: 9900, merchant: "예시교통", cancel: false });
});

it("ignores card bill withdrawals and reward points", () => {
  expect(parsePushPurchase("결제일 출금내역 안내\n테*트 님 12월 14일 결제대금 123,456원이 출금되었습니다.")).toBeNull();
  expect(parsePushPurchase("150원 적립\n토스페이 결제 혜택")).toBeNull();
});

it("reads Naver Pay payments and skips its point rewards", () => {
  expect(parsePushPurchase("예시의원\n예시의원에서 8,800원 결제되었습니다. (결제수단: 카드 간편결제)"))
    .toEqual({ amount: 8800, merchant: "예시의원", cancel: false });
  expect(parsePushPurchase("포인트적립\n머니카드 해외결제수수료 포인트적립 포인트 321원이 적립되었어요.")).toBeNull();
});

it("reads overseas approvals as a foreign amount for the inbox", async () => {
  const { parseOverseasApproval } = await import("../lib/push-ledger");
  expect(parseOverseasApproval("현대카드\n테스트 님, 현대 예시카드 해외승인 USD 12.34 12/01 9:00")).toEqual({ label: "USD 12.34" });
  expect(parseOverseasApproval("현대카드\n테스트 님, 현대 예시카드 해외승인취소 USD 12.34 12/01 9:00")).toBeNull();
  expect(parseOverseasApproval("현대카드\n테스트 님, 현대 예시몰 승인 15,000원 일시불, 12/01 9:00")).toBeNull();
});
