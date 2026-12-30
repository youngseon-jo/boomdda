import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "../app/api/card-push/route";

const { getUser, maybeSingle, rpc } = vi.hoisted(() => ({
  getUser: vi.fn(),
  maybeSingle: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/ledger", async () => import("../lib/ledger"));
vi.mock("@/lib/push-ledger", async () => import("../lib/push-ledger"));
vi.mock("@/lib/live-push", () => ({ checkOvertakesLater: vi.fn() }));

const token = "00000000-0000-4000-8000-000000000000";
const alert = new Request("https://example.test/api/card-push", { method: "POST" });
const send = (headers: HeadersInit) => POST(new Request(alert, {
  headers,
  body: JSON.stringify({ package: "com.kbcard.cxh.appcard", text: "결제 완료\n6,500원 예시 카페" }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "linked-account" } } });
  maybeSingle.mockResolvedValue({ data: { token } });
  rpc.mockResolvedValue({ data: "pending" });
});

it("accepts an app session only for the linked account", async () => {
  expect((await send({ "x-boomdda-card-user": "another-account" })).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  const response = await send({ "x-boomdda-card-user": "linked-account" });
  expect(await response.json()).toEqual({ status: "pending" });
  expect(rpc).toHaveBeenCalledWith("receive_card_push", expect.objectContaining({ p_token: token, p_amount: 6500 }));
});

it("rejects the retired Automate bearer token", async () => {
  expect((await send({ Authorization: `Bearer ${token}` })).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
});

it("queues a bank withdrawal for review without storing the raw alert", async () => {
  const response = await POST(new Request(alert, {
    headers: { "x-boomdda-card-user": "linked-account" },
    body: JSON.stringify({ package: "test.bank.app", text: "출금 20,000원\n예시상점 | 예시통장(0000)" }),
  }));
  expect(await response.json()).toEqual({ status: "pending" });
  expect(rpc).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledWith("receive_bank_withdrawal", {
    p_token: token, p_package: "test.bank.app", p_posted_at: null,
    p_hash: expect.any(String), p_merchant: "예시상점", p_amount: 20000,
  });
});

it("queues an overseas approval with its foreign amount for the user to convert", async () => {
  const response = await POST(new Request(alert, {
    headers: { "x-boomdda-card-user": "linked-account" },
    body: JSON.stringify({ package: "com.hyundaicard.appcard", text: "현대카드\n테스트 님, 현대 예시카드 해외승인 USD 12.34 12/13 1:19" }),
  }));
  expect(await response.json()).toEqual({ status: "pending" });
  expect(rpc).toHaveBeenCalledWith("receive_overseas_approval", {
    p_token: token, p_package: "com.hyundaicard.appcard", p_posted_at: null, p_hash: expect.any(String), p_label: "USD 12.34",
  });
});
