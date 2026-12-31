import { beforeAll, beforeEach, expect, it } from "vitest";
import { localDb } from "./local-db";

let db: Awaited<ReturnType<typeof localDb>>["db"];
let token: string;

beforeAll(async () => {
  const local = await localDb();
  db = local.db;
  const me = await local.addUser("나");
  token = (await db.query<{ token: string }>(
    "insert into public.webhook_tokens (user_id) values ($1) on conflict (user_id) do update set user_id = excluded.user_id returning token", [me],
  )).rows[0].token;
}, 60_000);
beforeEach(() => db.exec("delete from public.push_events; delete from public.entries"));

const push = async (app: string, second: number, merchant = "카페온도", cancel = false) => (await db.query<{ r: string }>(
  "select public.receive_card_push($1, $2, timestamptz '2026-12-01 13:00:00+09' + make_interval(secs => $3), $4, $4, '2026-12-01', $5, 5200, $6) as r",
  [token, app, second, `${app}:${merchant}:${cancel}`, merchant, cancel],
)).rows[0].r;
const entries = async () => (await db.query("select 1 from public.entries")).rows.length;

it.each([0, 2, 5])("다른 앱에서 %i초 뒤에 온 같은 결제는 한 건만 남긴다", async (gap) => {
  await push("card.app", 0, "예시카드 | 카페 온도");
  expect(await push("pay.app", gap)).toBe("duplicate");
  expect(await entries()).toBe(1);
});

it.each([5.1, 6, 30, 600])("%f초 뒤에 오면 지우지 않고 중복 의심으로 남긴다", async (gap) => {
  await push("card.app", 0, "예시카드 | 카페 온도");
  expect(await push("pay.app", gap)).toBe("possible_duplicate");
  expect(await entries()).toBe(2);
});

it("늦게 받은 알림의 시각이 더 이르더라도 5초 안이면 한 건이다", async () => {
  await push("card.app", 5);
  expect(await push("pay.app", 0)).toBe("duplicate");
});

it("5초 안이어도 가게가 다르면 중복 의심, 10분이 지나면 새 결제다", async () => {
  await push("card.app", 0);
  expect(await push("pay.app", 2, "동네마트")).toBe("possible_duplicate");
  await db.exec("delete from public.push_events; delete from public.entries");
  await push("card.app", 0);
  expect(["pending", "confirmed"]).toContain(await push("pay.app", 601));
});

it("취소 알림도 5초 안이면 한 번만 받는다", async () => {
  await push("card.app", 0);
  expect(await push("card.app", 60, "카페온도", true)).toBe("cancel_pending");
  expect(await push("pay.app", 65, "카페온도", true)).toBe("duplicate");
  expect(await push("pay.app", 66, "카페온도", true)).toBe("cancel_pending");
});

it("로그인한 사용자가 판정 함수를 직접 부를 수 없다", async () => {
  const { rows } = await db.query<{ a: boolean; b: boolean }>(`select has_function_privilege('authenticated', p.oid, 'execute') as a,
    has_function_privilege('anon', p.oid, 'execute') as b from pg_proc p where p.proname = 'receive_card_push'`);
  expect(rows).toEqual([{ a: false, b: false }]);
});
