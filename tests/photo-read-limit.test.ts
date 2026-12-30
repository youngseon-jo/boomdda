import { beforeEach, expect, it, vi } from "vitest";
import { localDb } from "./local-db";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "user" } } }) }, rpc }),
}));
import { POST } from "../app/api/photo-read/route";

const paidCall = vi.fn(async () => Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: '{"rows":[]}' }] }));
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const read = (body: Uint8Array<ArrayBuffer> = png) => POST(new Request("http://localhost/api/photo-read", { method: "POST", body }));

beforeEach(() => {
  rpc.mockReset();
  paidCall.mockClear();
  vi.stubGlobal("fetch", paidCall);
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
});

it("한도 안에서는 한 번 세고 판독한다", async () => {
  rpc.mockResolvedValue({ data: "ok", error: null });
  expect((await read()).status).toBe(200);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("claim_photo_read");
  expect(paidCall).toHaveBeenCalledOnce();
});

it.each([
  ["내 한도를 넘으면", { data: "user_limit", error: null }, 429],
  ["전체 한도를 넘으면", { data: "total_limit", error: null }, 429],
  ["횟수를 셀 수 없으면", { data: null, error: { message: "down" } }, 503],
])("%s 유료 API를 부르지 않는다", async (_, claim, status) => {
  rpc.mockResolvedValue(claim);
  expect((await read()).status).toBe(status);
  expect(paidCall).not.toHaveBeenCalled();
});

it("사진이 아니면 횟수를 쓰지 않는다", async () => {
  expect((await read(new Uint8Array([1, 2, 3]))).status).toBe(415);
  expect(rpc).not.toHaveBeenCalled();
});

it("DB는 한 사람 100장, 전체 500장까지만 허용하고 날이 바뀌면 다시 센다", async () => {
  const { db, addUser, as } = await localDb();
  const claim = async (user: string) => (await as<{ r: string }>(user, "select public.claim_photo_read() as r"))[0].r;
  const [first, second] = [await addUser("하나"), await addUser("둘")];
  for (let i = 0; i < 100; i++) expect(await claim(first)).toBe("ok");
  expect(await claim(first)).toBe("user_limit");
  expect(await claim(second)).toBe("ok");

  await db.exec("update public.photo_reads set count = 499 where count = 100");
  expect(await claim(second)).toBe("total_limit");
  await db.query("delete from auth.users where id = $1", [first]);
  expect(await claim(second)).toBe("total_limit");

  await db.exec("update public.photo_reads set day = day - 1");
  expect(await claim(second)).toBe("ok");
  expect((await db.query("select * from public.photo_reads")).rows).toHaveLength(1);

  await expect(as(second, "select * from public.photo_reads")).rejects.toThrow("permission denied");
  await expect(as("", "select public.claim_photo_read()")).rejects.toThrow("not signed in");
});
