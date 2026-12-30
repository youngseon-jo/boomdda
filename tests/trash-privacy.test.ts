import { beforeAll, expect, it } from "vitest";
import { localDb } from "./local-db";

let as: Awaited<ReturnType<typeof localDb>>["as"];
let me: string, mate: string, stranger: string;
let kept: number, trashed: number, plan: number;

const ids = (user: string, table: string, column = "id") =>
  as<{ id: number }>(user, `select ${column} as id from public.${table} order by 1`).then((rows) => rows.map((row) => Number(row.id)));

beforeAll(async () => {
  const local = await localDb();
  as = local.as;
  [me, mate, stranger] = [await local.addUser("나"), await local.addUser("친구"), await local.addUser("남")];
  const [group] = await as<{ invite_code: string }>(me, "select * from public.create_group('테스트')");
  await as(mate, "select public.join_group($1)", [group.invite_code]);
  const add = async (name: string) => Number((await as<{ id: number }>(me, "select public.add_entry('2026-12-01', $1, 4500) as id", [name]))[0].id);
  kept = await add("커피");
  trashed = await add("비밀 선물");
  for (const id of [kept, trashed]) {
    await as(me, "select public.edit_entry($1, '2026-12-01', '고친 이름', 5000, false)", [id]);
    await as(me, "select public.partial_cancel($1, 1000)", [id]);
  }
  await as(me, "select public.set_entry_trashed($1, true)", [trashed]);
  plan = Number((await as<{ id: number }>(me, "select public.add_installment('2026-12-01', '노트북', 300000, 3) as id"))[0].id);
});

it("친구는 휴지통에 없는 기록과 이력을 그대로 본다", async () => {
  expect(await ids(mate, "entries")).toContain(kept);
  expect(await ids(mate, "entry_edits", "entry_id")).toContain(kept);
  expect(await ids(mate, "entry_cancellations", "entry_id")).toContain(kept);
  expect(await ids(mate, "installments")).toEqual([plan]);
});

it("친구는 휴지통 기록과 그 이력을 읽지 못한다", async () => {
  expect(await ids(mate, "entries")).not.toContain(trashed);
  expect(await ids(mate, "entry_edits", "entry_id")).not.toContain(trashed);
  expect(await ids(mate, "entry_cancellations", "entry_id")).not.toContain(trashed);
});

it("본인은 휴지통 기록을 보고 복원할 수 있고, 복원하면 친구에게 다시 보인다", async () => {
  expect(await ids(me, "entries")).toContain(trashed);
  expect(await ids(me, "entry_edits", "entry_id")).toContain(trashed);
  await as(me, "select public.set_entry_trashed($1, false)", [trashed]);
  expect(await ids(mate, "entries")).toContain(trashed);
  await as(me, "select public.set_entry_trashed($1, true)", [trashed]);
});

it("할부 전체를 휴지통에 넣으면 할부와 회차가 친구에게서 사라진다", async () => {
  await as(me, "select public.set_installment_trashed($1, true)", [plan]);
  expect(await ids(mate, "installments")).toEqual([]);
  expect(await ids(mate, "entries")).toEqual([kept]);
  expect(await ids(me, "installments")).toEqual([plan]);
});

it("같은 그룹이 아니면 아무 기록도 읽지 못한다", async () => {
  for (const table of ["entries", "installments"]) expect(await ids(stranger, table)).toEqual([]);
});
