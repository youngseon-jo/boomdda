// Integration test against the real Supabase project: checks RLS isolation.
// Creates 3 throwaway users (A and B share a group, C is alone) and deletes them afterwards.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePastedLedger } from "../lib/pasted-ledger";
import { excelLedgerText } from "../lib/excel-ledger";
import { Workbook } from "exceljs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = crypto.randomUUID().slice(0, 8);
type User = { id: string; db: SupabaseClient };
const users: Record<"a" | "b" | "c", User> = {} as never;

async function makeUser(tag: "a" | "b" | "c"): Promise<User> {
  const email = `rls-${run}-${tag}@example.test`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `테스트${tag.toUpperCase()}` },
  });
  if (error) throw error;
  const db = createClient(url, publishable, { auth: { persistSession: false } });
  const { error: signInError } = await db.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: data.user.id, db };
}

beforeAll(async () => {
  users.a = await makeUser("a");
  users.b = await makeUser("b");
  users.c = await makeUser("c");

  const { data: group, error } = await users.a.db.rpc("create_group", { group_name: "테스트그룹" });
  if (error) throw error;
  const { error: joinError } = await users.b.db.rpc("join_group", { code: group.invite_code });
  if (joinError) throw joinError;
  const { error: cError } = await users.c.db.rpc("create_group", { group_name: "C혼자" });
  if (cError) throw cError;

  for (const name of ["커피", "점심"]) {
    const { error: insertError } = await users.a.db.rpc("add_entry", {
      p_date: "2026-12-01",
      p_name: name,
      p_amount: 4500,
    });
    if (insertError) throw insertError;
  }
});

afterAll(async () => {
  await admin.storage.from("avatars").remove([`${users.b?.id}/me.png`]);
  for (const u of Object.values(users)) if (u) await admin.auth.admin.deleteUser(u.id);
});

describe("signup trigger", () => {
  it("creates profile from metadata and a webhook token", async () => {
    const { data: profile } = await users.a.db.from("profiles").select("nickname").eq("id", users.a.id).single();
    expect(profile?.nickname).toBe("테스트A");
    const { data: tokens } = await users.a.db.from("webhook_tokens").select("token");
    expect(tokens).toHaveLength(1);
  });
});

describe("entries", () => {
  it("assigns seq per user server-side (read with admin; clients cannot see seq)", async () => {
    const { data } = await admin.from("entries").select("seq").eq("user_id", users.a.id).order("seq");
    expect(data?.map((r) => r.seq)).toEqual([1, 2]);
  });

  it("hides seq from clients", async () => {
    const { error } = await users.a.db.from("entries").select("seq");
    expect(error).not.toBeNull();
  });

  it("denies direct insert, update and delete (RPC only)", async () => {
    const ins = await users.a.db.from("entries").insert({ date: "2026-12-01", name: "직접", amount: 1 });
    const upd = await users.a.db.from("entries").update({ amount: 1 }).eq("user_id", users.a.id);
    const del = await users.a.db.from("entries").delete().eq("user_id", users.a.id);
    expect(ins.error).not.toBeNull();
    expect(upd.error).not.toBeNull();
    expect(del.error).not.toBeNull();
  });

  it("never reuses seq after a row is purged", async () => {
    const { data: id } = await users.a.db.rpc("add_entry", { p_date: "2026-12-02", p_name: "임시", p_amount: 100 });
    await admin.from("entries").delete().eq("id", id);
    const { data: id2 } = await users.a.db.rpc("add_entry", { p_date: "2026-12-02", p_name: "다음", p_amount: 100 });
    const { data } = await admin.from("entries").select("seq").eq("id", id2).single();
    expect(data?.seq).toBe(4);
    await admin.from("entries").delete().eq("id", id2);
  });

  it("partial cancel cannot exceed the original amount and updates counted_amount", async () => {
    const { data: id } = await users.a.db.rpc("add_entry", { p_date: "2026-12-03", p_name: "쇼핑", p_amount: 56000 });
    expect((await users.a.db.rpc("partial_cancel", { p_id: id, p_amount: 53000 })).error).toBeNull();
    expect((await users.a.db.rpc("partial_cancel", { p_id: id, p_amount: 4000 })).error).not.toBeNull();
    const { data } = await users.a.db.from("entries").select("counted_amount").eq("id", id).single();
    expect(data?.counted_amount).toBe(3000);
    await admin.from("entries").delete().eq("id", id);
  });

  it("cancel and trash zero the contribution and are reversible", async () => {
    const { data: id } = await users.a.db.rpc("add_entry", { p_date: "2026-12-03", p_name: "택시", p_amount: 9000 });
    await users.a.db.rpc("set_entry_canceled", { p_id: id, p_canceled: true });
    await users.a.db.rpc("set_entry_trashed", { p_id: id, p_trashed: true });
    await users.a.db.rpc("set_entry_trashed", { p_id: id, p_trashed: false });
    let { data } = await users.a.db.from("entries").select("counted_amount").eq("id", id).single();
    expect(data?.counted_amount).toBe(0);
    await users.a.db.rpc("set_entry_canceled", { p_id: id, p_canceled: false });
    ({ data } = await users.a.db.from("entries").select("counted_amount").eq("id", id).single());
    expect(data?.counted_amount).toBe(9000);
    await admin.from("entries").delete().eq("id", id);
  });

  it("group mate can read, outsider cannot", async () => {
    const { data: b } = await users.b.db.from("entries").select("id").eq("user_id", users.a.id);
    const { data: c } = await users.c.db.from("entries").select("id").eq("user_id", users.a.id);
    expect(b).toHaveLength(2);
    expect(c).toHaveLength(0);
  });

  it("group mate cannot change someone else's entry through RPCs", async () => {
    const { data: rows } = await users.a.db.from("entries").select("id").eq("user_id", users.a.id);
    const { error } = await users.b.db.rpc("set_entry_trashed", { p_id: rows![0].id, p_trashed: true });
    expect(error).not.toBeNull();
    const { data } = await users.a.db.from("entries").select("amount");
    expect(data).toHaveLength(2);
    expect(data?.every((r) => r.amount === 4500)).toBe(true);
  });

  it("add_entry always writes as the caller", async () => {
    const { data: id } = await users.b.db.rpc("add_entry", { p_date: "2026-12-01", p_name: "내 것", p_amount: 1 });
    const { data } = await admin.from("entries").select("user_id").eq("id", id).single();
    expect(data?.user_id).toBe(users.b.id);
    await admin.from("entries").delete().eq("id", id);
  });
});

describe("secrets and profiles", () => {
  it("group mate sees only own webhook token", async () => {
    const { data } = await users.b.db.from("webhook_tokens").select("user_id");
    expect(data?.map((r) => r.user_id)).toEqual([users.b.id]);
  });

  it("profiles visible to mates only", async () => {
    const { data: b } = await users.b.db.from("profiles").select("id").eq("id", users.a.id);
    const { data: c } = await users.c.db.from("profiles").select("id").eq("id", users.a.id);
    expect(b).toHaveLength(1);
    expect(c).toHaveLength(0);
  });

  it("merchant aliases are private", async () => {
    await users.a.db.from("merchant_aliases").insert({ raw_merchant: "스타벅스코리아", name: "커피" });
    const { data } = await users.b.db.from("merchant_aliases").select("name").eq("user_id", users.a.id);
    expect(data).toHaveLength(0);
  });

  it("anonymous client reads nothing", async () => {
    const anon = createClient(url, publishable, { auth: { persistSession: false } });
    const { data } = await anon.from("entries").select("id");
    expect(data ?? []).toHaveLength(0);
  });
});

describe("groups", () => {
  it("invalid invite code is rejected", async () => {
    const { error } = await users.c.db.rpc("join_group", { code: "nope" });
    expect(error).not.toBeNull();
  });

  it("outsider cannot see the group", async () => {
    const { data } = await users.c.db.from("groups").select("name");
    expect(data?.map((g) => g.name)).toEqual(["C혼자"]);
  });
});

describe("group bot image", () => {
  it("only the group creator can set it; members see it", async () => {
    const { data: g } = await users.a.db.rpc("ensure_my_group");
    expect((await users.b.db.rpc("set_group_bot_image", { gid: g.id, url: "https://x/y.png" })).error).not.toBeNull();
    expect((await users.a.db.rpc("set_group_bot_image", { gid: g.id, url: "https://x/y.png" })).error).toBeNull();
    const { data } = await users.b.db.from("groups").select("bot_image_url").eq("id", g.id).single();
    expect(data?.bot_image_url).toBe("https://x/y.png");
  });

  it("only the group creator can upload to the group's bot-images folder", async () => {
    const { data: g } = await users.a.db.rpc("ensure_my_group");
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
    const mine = await users.a.db.storage.from("bot-images").upload(`${g.id}/t.png`, png, { contentType: "image/png" });
    expect(mine.error).toBeNull();
    const mate = await users.b.db.storage.from("bot-images").upload(`${g.id}/u.png`, png, { contentType: "image/png" });
    expect(mate.error).not.toBeNull();
    await admin.storage.from("bot-images").remove([`${g.id}/t.png`]);
  });

  it("group_month_totals counts only non-fixed counted spend, for members", async () => {
    const { data: g } = await users.a.db.rpc("ensure_my_group");
    const { data } = await users.b.db.rpc("group_month_totals", { gid: g.id, from_date: "2026-12-01", to_date: "2026-12-31" });
    const a = data?.find((r: { user_id: string }) => r.user_id === users.a.id);
    expect(Number(a?.total)).toBe(9000);
    const { data: outsider } = await users.c.db.rpc("group_month_totals", { gid: g.id, from_date: "2026-12-01", to_date: "2026-12-31" });
    expect(outsider).toHaveLength(0);
  });
});

describe("avatars storage", () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

  it("can upload to own folder", async () => {
    const { error } = await users.b.db.storage.from("avatars").upload(`${users.b.id}/me.png`, png);
    expect(error).toBeNull();
  });

  it("cannot upload to someone else's folder", async () => {
    const { error } = await users.b.db.storage.from("avatars").upload(`${users.a.id}/hack.png`, png);
    expect(error).not.toBeNull();
  });
});

it("saves reviewed text, Excel, and photo rows once and updates the monthly total after a refund edit", async () => {
  const { db, id } = users.a;
  const day = "2025-03-09";
  const parsedText = parsePastedLedger("2025년 3월 9일\n• 예시 식사 10,000원", day);
  const book = new Workbook();
  book.addWorksheet("테스트").addRows([["일자", "내역", "금액"], [day, "예시 교통", 2000], ["2025-03-10", "빵원", 0]]);
  const parsedExcel = parsePastedLedger(excelLedgerText(book), day);
  const source = (text: string) => createHash("sha256").update(`${run}:${text}`).digest("hex");
  for (const [index, input] of [parsedText, parsedExcel].entries()) {
    const rows = input.rows.map((row) => ({
      source_ref: source(`${index}:${row.line}`), date: row.date,
      name: row.raw, raw: row.raw, amount: row.amount, is_fixed: false,
    }));
    const first = await db.rpc("import_pasted_entries", { p_rows: rows });
    expect(first.error).toBeNull();
    expect(first.data).toBe(rows.length);
    const second = await db.rpc("import_pasted_entries", { p_rows: rows });
    expect(second.error).toBeNull();
    expect(second.data).toBe(0);
  }
  const p_rows = [{
    source_ref: source("photo"), date: day, name: "예시 환불", raw: "예시 가맹점",
    card: "", amount: -3000, is_fixed: false,
  }];
  expect((await db.rpc("import_photo_entries", { p_rows })).data).toBe(1);
  expect((await db.rpc("import_photo_entries", { p_rows })).data).toBe(0);
  const saved = await db.from("entries").select("id,amount,source,counted_amount").eq("user_id", id).eq("date", day);
  expect(saved.error).toBeNull();
  expect(saved.data).toHaveLength(3);
  expect(saved.data?.reduce((sum, row) => sum + row.counted_amount, 0)).toBe(9000);
  const refund = saved.data?.find((row) => row.source === "screenshot" && row.amount === -3000);
  expect(refund).toBeDefined();
  expect((await db.rpc("edit_entry", {
    p_id: refund!.id, p_date: day, p_name: "예시 환불", p_amount: -4000, p_is_fixed: false,
  })).error).toBeNull();
  const group = await db.rpc("ensure_my_group");
  expect(group.error).toBeNull();
  const totals = await db.rpc("group_month_totals", { gid: group.data.id, from_date: "2025-03-01", to_date: "2025-03-31" });
  expect(totals.error).toBeNull();
  expect(Number(totals.data?.find((row: { user_id: string }) => row.user_id === id)?.total)).toBe(8000);
  const close = await db.from("day_closes").select("date").eq("user_id", id).eq("date", "2025-03-10").single();
  expect(close.data?.date).toBe("2025-03-10");
});

it("authenticates card pushes, deduplicates replays, and holds conflicts even with auto-confirm", async () => {
  const { db, id } = users.a;
  const { data: config } = await db.from("webhook_tokens").select("token").eq("user_id", id).single();
  expect(config?.token).toBeDefined();
  const payload = {
    p_token: config?.token,
    p_package: "test.card.app",
    p_posted_at: "2025-03-12T10:00:00+09:00",
    p_text: "카드 승인\n5,000원 예시 카페",
    p_hash: createHash("sha256").update(run).digest("hex"),
    p_date: "2025-03-12",
    p_merchant: "예시 카페",
    p_amount: 5000,
  };
  expect((await admin.rpc("receive_card_push", { ...payload, p_token: crypto.randomUUID() })).data).toBe("unauthorized");
  expect((await db.rpc("receive_card_push", payload)).error).not.toBeNull();
  expect((await admin.rpc("receive_card_push", payload)).data).toBe("pending");
  expect((await admin.rpc("receive_card_push", payload)).data).toBe("duplicate");
  expect((await db.rpc("set_push_auto_confirm", { enabled: true })).error).toBeNull();
  expect((await admin.rpc("receive_card_push", {
    ...payload, p_package: "test.wallet.app", p_merchant: "예시카드 | 예시 카페",
    p_posted_at: "2025-03-12T10:00:00.100+09:00", p_hash: createHash("sha256").update(`${run}:wallet`).digest("hex"),
  })).data).toBe("duplicate");
  expect((await admin.rpc("receive_card_push", {
    ...payload, p_package: "test.other.app", p_merchant: "\u200e예시 카페",
    p_posted_at: "2025-03-12T10:00:01.600+09:00", p_hash: createHash("sha256").update(`${run}:other`).digest("hex"),
  })).data).toBe("duplicate");
  expect((await admin.rpc("receive_card_push", {
    ...payload, p_package: "test.wallet.app", p_merchant: "다른 예시 가게",
    p_hash: createHash("sha256").update(`${run}:different`).digest("hex"),
  })).data).toBe("possible_duplicate");
  const { data: own } = await db.from("push_events").select("entry_id,suspected_duplicate").eq("user_id", id);
  expect(own).toHaveLength(2);
  const { data: peer } = await users.b.db.from("push_events").select("id").eq("user_id", id);
  expect(peer).toEqual([]);
  const duplicate = own?.find((event) => event.suspected_duplicate);
  expect(duplicate).toBeDefined();
  const firstId = own?.find((event) => !event.suspected_duplicate)?.entry_id;
  expect((await db.rpc("confirm_push_entry", { p_id: firstId, p_name: "커피", p_fixed: false })).error).toBeNull();
  const { data: entry } = await db.from("entries").select("review_status,name,counted_amount").eq("id", firstId).single();
  expect(entry).toEqual({ review_status: "confirmed", name: "커피", counted_amount: 5000 });
});

it("keeps the inbox count accurate across parallel delivery, confirmation, trash, and restore", async () => {
  const { db, id } = users.b;
  const { data: config } = await db.from("webhook_tokens").select("token").eq("user_id", id).single();
  expect(config?.token).toBeDefined();
  const day = "2025-04-10";
  const alerts = Array.from({ length: 5 }, (_, index) => ({
    p_token: config?.token,
    p_package: "test.card.app",
    p_posted_at: `${day}T11:0${index}:00+09:00`,
    p_text: `카드 승인\n${1000 + index}원 예시 ${index}`,
    p_hash: createHash("sha256").update(`${run}:batch:${index}`).digest("hex"),
    p_date: day,
    p_merchant: `예시 ${index}`,
    p_amount: 1000 + index,
  }));
  const delivered = await Promise.all([...alerts, alerts[0]].map((payload) => admin.rpc("receive_card_push", payload)));
  expect(delivered.every((result) => !result.error)).toBe(true);
  expect(delivered.map((result) => result.data).sort()).toEqual(["duplicate", ...Array(5).fill("pending")]);

  const pending = () => db.from("entries").select("id", { count: "exact" })
    .eq("user_id", id).eq("review_status", "pending").is("trashed_at", null).order("id");
  const first = await pending();
  expect(first.error).toBeNull();
  expect(first.count).toBe(5);
  const [confirmed, trashed] = first.data!;
  expect((await db.rpc("confirm_push_entry", { p_id: confirmed.id, p_name: "수정한 예시", p_fixed: false })).error).toBeNull();
  expect((await pending()).count).toBe(4);
  expect((await db.rpc("set_entry_trashed", { p_id: trashed.id, p_trashed: true })).error).toBeNull();
  expect((await pending()).count).toBe(3);
  expect((await db.rpc("set_entry_trashed", { p_id: trashed.id, p_trashed: false })).error).toBeNull();
  expect((await pending()).count).toBe(4);
});

it("keeps trashed imports out of totals, restores them, and blocks re-import", async () => {
  const { db, id } = users.b;
  const day = "2025-06-12";
  const pasted = {
    source_ref: createHash("sha256").update(`${run}:trash-paste`).digest("hex"),
    date: day, name: "예시 텍스트", raw: "예시 텍스트", amount: 4500, is_fixed: false,
  };
  const photo = {
    ...pasted, source_ref: createHash("sha256").update(`${run}:trash-photo`).digest("hex"),
    name: "예시 사진", raw: "예시 사진", amount: 6000,
  };
  for (const [row, source] of [[pasted, "paste"], [photo, "screenshot"]] as const) {
    const trashed = await db.rpc("trash_import_entries", { p_rows: [row], p_source: source });
    expect(trashed.error).toBeNull();
    expect(trashed.data).toBe(1);
  }
  expect((await db.rpc("import_pasted_entries", { p_rows: [pasted] })).data).toBe(0);
  expect((await db.rpc("import_photo_entries", { p_rows: [photo] })).data).toBe(0);
  const rows = await db.from("entries").select("id,source,trashed_at,counted_amount").eq("user_id", id).eq("date", day);
  expect(rows.error).toBeNull();
  expect(rows.data).toHaveLength(2);
  expect(rows.data?.every((row) => row.trashed_at && row.counted_amount === 0)).toBe(true);
  const group = await db.rpc("ensure_my_group");
  expect(group.error).toBeNull();
  const total = async () => {
    const { data, error } = await db.rpc("group_month_totals", { gid: group.data.id, from_date: day, to_date: day });
    expect(error).toBeNull();
    return Number(data.find((row: { user_id: string }) => row.user_id === id)?.total);
  };
  expect(await total()).toBe(0);
  const photoId = rows.data?.find((row) => row.source === "screenshot")?.id;
  expect(photoId).toBeDefined();
  expect((await db.rpc("set_entry_trashed", { p_id: photoId, p_trashed: false })).error).toBeNull();
  expect(await total()).toBe(6000);
});
