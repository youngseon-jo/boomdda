import { beforeAll, expect, it } from "vitest";
import { localDb } from "./local-db";

let as: Awaited<ReturnType<typeof localDb>>["as"];
let me: string, mate: string;
let entry: number;

beforeAll(async () => {
  const local = await localDb();
  as = local.as;
  [me, mate] = [await local.addUser("나"), await local.addUser("친구")];
  const [group] = await as<{ invite_code: string }>(me, "select * from public.create_group('테스트')");
  await as(mate, "select public.join_group($1)", [group.invite_code]);
  entry = Number((await as<{ id: number }>(me, "select public.add_entry('2026-12-01', '예시병원', 4500) as id"))[0].id);
  await local.db.query("update public.entries set raw_merchant = '예시병원', card = '예시카드' where id = $1", [entry]);
  await as(me, "select public.edit_entry($1, '2026-12-01', '생활비', 4500, false)", [entry]);
});

it("친구는 바꾼 이름만 보고 원래 가맹점명, 카드, 수정 전 이름은 읽지 못한다", async () => {
  expect(await as(mate, "select name from public.entries where id = $1", [entry])).toEqual([{ name: "생활비" }]);
  await expect(as(mate, "select raw_merchant from public.entries")).rejects.toThrow(/permission denied/);
  await expect(as(mate, "select id from public.entries where raw_merchant = '예시병원'")).rejects.toThrow(/permission denied/);
  await expect(as(mate, "select card from public.entries")).rejects.toThrow(/permission denied/);
  await expect(as(mate, "select old_name from public.entry_edits")).rejects.toThrow(/permission denied/);
  expect(await as(mate, "select old_amount from public.entry_edits where entry_id = $1", [entry])).toEqual([{ old_amount: 4500 }]);
});

it("사진 중복 확인용 함수는 본인 기록만, 휴지통과 취소를 빼고 돌려준다", async () => {
  const read = (user: string) => as(user, "select amount, name, raw_merchant from public.my_entry_merchants(array['2026-12-01']::date[])");
  expect(await read(me)).toEqual([{ amount: 4500, name: "생활비", raw_merchant: "예시병원" }]);
  expect(await read(mate)).toEqual([]);
  await as(me, "select public.set_entry_trashed($1, true)", [entry]);
  expect(await read(me)).toEqual([]);
  await as(me, "select public.set_entry_trashed($1, false)", [entry]);
  await as(me, "select public.set_entry_canceled($1, true)", [entry]);
  expect(await read(me)).toEqual([]);
});
