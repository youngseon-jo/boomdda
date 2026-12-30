"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { GROUP_COOKIE } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { isDate, safePath, todayKst } from "@/lib/ledger";
import { createHash } from "node:crypto";
import { addMissingDays, parsePastedLedger } from "@/lib/pasted-ledger";
import { isProfileColor } from "@/lib/profile-colors";
import { isPushEndpoint } from "@/lib/notify";
import { deleteAccount } from "@/lib/account";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkOvertakesLater } from "@/lib/live-push";
import { parseFixedKind, type FixedKind } from "@/lib/fixed-kind";
import { fixedScopeRange, parseFixedScope, scopeReachesFuture } from "@/lib/fixed-scope";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const int = (fd: FormData, k: string) => {
  const n = Number(str(fd, k).replace(/[,원\s]/g, ""));
  if (!Number.isSafeInteger(n)) throw new Error("금액을 숫자로 입력해 주세요.");
  return n;
};
const date = (fd: FormData) => {
  const d = str(fd, "date");
  if (!isDate(d)) throw new Error("날짜를 확인해 주세요.");
  return d;
};

async function db() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return { supabase, userId: data.claims.sub as string };
}

async function run(p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error) throw new Error(error.message);
  checkOvertakesLater(); // most runs move a total; the rest find nothing to say
  revalidatePath("/", "layout");
}

const back = (fd: FormData, fallback: string) => {
  redirect(safePath(str(fd, "back"), fallback));
};

async function writeEntry(fd: FormData) {
  const { supabase } = await db();
  const d = date(fd);
  const amount = int(fd, "amount");
  if (amount <= 0 || amount > 999_999_999) throw new Error("금액을 확인해 주세요.");
  if (fd.get("installment") === "on") {
    const months = Number(str(fd, "months"));
    const mode = str(fd, "mode") === "lump" ? "lump" : "monthly";
    if (!Number.isInteger(months) || months < 2 || months > 24 || amount < months) throw new Error("할부 개월 수를 확인해 주세요.");
    await run(
      supabase.rpc("add_installment_classified", {
        p_date: d, p_name: str(fd, "name"), p_total: amount, p_months: months, p_mode: mode,
        p_kind: parseFixedKind(fd.get("is_fixed")), p_plea: str(fd, "plea") || null,
      }),
    );
    return d;
  }
  await run(
    supabase.rpc("add_entry_classified", {
      p_date: d,
      p_name: str(fd, "name"),
      p_amount: amount,
      p_kind: parseFixedKind(fd.get("is_fixed")),
      p_plea: str(fd, "plea") || null,
    }),
  );
  return d;
}

export async function addEntry(fd: FormData) {
  const d = await writeEntry(fd);
  back(fd, `/?date=${d}`);
}

/** Spread classification within the selected date range. */
async function applyFixedScope(fd: FormData, name: string, day: string, kind: FixedKind | null) {
  const { supabase } = await db();
  const scope = parseFixedScope(fd.get("scope"));
  const range = fixedScopeRange(scope, day);
  await run(supabase.rpc("apply_fixed_kind_scope", {
    p_name: name, p_kind: kind,
    p_from: range ? range.from ?? "-infinity" : null, // "all" reaches every past record too
    p_to: range?.to ?? null,
    p_future: scopeReachesFuture(scope),
  }));
}

export async function reviewFixedKinds(fd: FormData) {
  const { supabase } = await db();
  const names = [...new Set(fd.getAll("review_name").map(String))];
  const rows = names.map(name => ({ name, kind: parseFixedKind(fd.get("review-" + name)) })).filter(row => row.kind);
  if (!rows.length) return;
  await run(supabase.rpc("review_fixed_kinds_for_month", { p_rows: rows, p_month: date(fd), p_scope: fd.get("scope") === "month" ? "month" : "all" }));
}

export async function addFixedEntry(fd: FormData) {
  const kind = parseFixedKind(fd.get("is_fixed"));
  if (!kind) throw new Error("고정비 분류를 선택해 주세요.");
  const d = await writeEntry(fd);
  await applyFixedScope(fd, str(fd, "name"), d, kind);
  back(fd, `/fixed?date=${d}`);
}

export async function saveQuickEntry(fd: FormData) {
  try {
    const d = await writeEntry(fd);
    return { date: d, message: fd.get("installment") === "on" ? `할부 ${str(fd, "months")}개월을 등록했어요. 다음 회차는 매달 1일에 나타나요.` : "1건 등록했어요." };
  } catch {
    return { date: null, message: "지출을 저장하지 못했어요. 입력 내용을 확인하고 다시 시도해 주세요." };
  }
}

export async function savePastedEntries(fd: FormData) {
  const { supabase } = await db();
  const input = String(fd.get("input") ?? "");
  const base = str(fd, "base_date");
  if (!input || input.length > 30_000 || !isDate(base)) return { ok: false, message: "원문과 기준 날짜를 확인해 주세요." };
  const parsed = parsePastedLedger(input, base);
  const excelDay = str(fd, "excel_review_day");
  if (excelDay && (!isDate(excelDay) || excelDay > todayKst())) return { ok: false, message: "검토 날짜를 확인해 주세요." };
  const confirmedGaps = fd.getAll("confirmed_gap").filter(isDate);
  const { rows } = excelDay ? addMissingDays(parsed, excelDay, confirmedGaps) : parsed;
  const digest = createHash("sha256").update(input).digest("hex");
  const selected = [];
  const trash = str(fd, "operation") === "trash";
  let skippedClosures = 0;
  for (const row of rows) {
    if (fd.get(`include-${row.line}`) !== "on") continue;
    if (trash && row.amount === 0) {
      skippedClosures++;
      continue;
    }
    const name = row.amount === 0 ? "빵원" : str(fd, `name-${row.line}`);
    const entryDate = str(fd, `date-${row.line}`);
    const plea = row.amount === 0 ? "" : str(fd, `plea-${row.line}`);
    const amountKey = `amount-${row.line}`;
    const editedAmount = str(fd, amountKey);
    let amount = row.amount;
    if (row.amount !== 0 && fd.has(amountKey)) {
      amount = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(editedAmount) ? Number(editedAmount.replaceAll(",", "")) : NaN;
    }
    if (!name || name.length > 50 || !isDate(entryDate)) {
      return { ok: false, message: `${row.line}번째 줄의 날짜와 항목 이름을 확인해 주세요.` };
    }
    if (!Number.isSafeInteger(amount) || Math.abs(amount) > 999_999_999 || (amount === 0 && row.amount !== 0)) {
      return { ok: false, message: `${row.line}번째 줄의 금액을 확인해 주세요.` };
    }
    if (plea.length > 160) return { ok: false, message: `${row.line}번째 줄의 변명은 160자까지 적을 수 있어요.` };
    selected.push({
      source_ref: createHash("sha256").update(row.inferred ? `excel-missing-day:${entryDate}` : `${digest}:${row.line}`).digest("hex"),
      date: entryDate,
      name,
      raw: row.raw,
      plea,
      amount,
      is_fixed: parseFixedKind(fd.get(`fixed-${row.line}`)) === "survival",
      fixed_kind: parseFixedKind(fd.get(`fixed-${row.line}`)),
    });
  }
  if (!selected.length) return { ok: false, message: skippedClosures
    ? "빵원 마감은 카드의 삭제 버튼으로 검토 목록에서 뺄 수 있어요."
    : "처리할 항목을 체크해 주세요." };
  if (selected.length > 100) return { ok: false, message: "한 번에 100건까지 저장할 수 있어요." };
  const withPlea = selected.some((row) => row.plea || row.fixed_kind);
  const { data, error } = trash
    ? await supabase.rpc(withPlea ? "trash_import_entries_with_pleas" : "trash_import_entries", { p_rows: selected, p_source: "paste" })
    : await supabase.rpc(withPlea ? "import_pasted_entries_with_pleas" : "import_pasted_entries", { p_rows: selected });
  if (error?.code === "PGRST202" && withPlea) return { ok: false, message: "변명을 저장하려면 데이터베이스 업데이트가 필요해요." };
  if (error) return { ok: false, message: "가져오기를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  checkOvertakesLater();
  revalidatePath("/", "layout");
  return {
    ok: true,
    saved: Number(data),
    skipped: selected.length - Number(data),
    message: `${data}건 ${trash ? "휴지통으로 옮겼어요." : "등록했어요."} 이미 처리된 항목 ${selected.length - Number(data)}건은 건너뛰었어요.${skippedClosures ? " 빵원 마감은 검토 목록에 남겼어요." : ""}`,
  };
}

export async function savePhotoEntries(rows: {
  source_ref: string; date: string; name: string; raw: string; card: string; amount: number; is_fixed: boolean; fixed_kind?: FixedKind | null; plea: string;
}[], trash = false) {
  const { supabase } = await db();
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100 || rows.some((row) =>
    !row || !isDate(row.date) || !/^[a-f0-9]{64}$/.test(row.source_ref) ||
    typeof row.name !== "string" || !row.name.trim() || row.name.trim().length > 50 ||
    typeof row.raw !== "string" || row.raw.length > 100 ||
    typeof row.card !== "string" || row.card.length > 50 ||
    typeof row.plea !== "string" || row.plea.length > 160 ||
    !Number.isSafeInteger(row.amount) || row.amount === 0 || Math.abs(row.amount) > 999_999_999 ||
    typeof row.is_fixed !== "boolean")) {
    return { ok: false, message: "선택한 항목의 날짜·이름·금액을 확인해 주세요. 한 번에 100건까지 저장할 수 있어요." };
  }
  const withPlea = rows.some((row) => row.plea || row.fixed_kind);
  const { data, error } = trash
    ? await supabase.rpc(withPlea ? "trash_import_entries_with_pleas" : "trash_import_entries", { p_rows: rows, p_source: "screenshot" })
    : await supabase.rpc(withPlea ? "import_photo_entries_with_pleas" : "import_photo_entries", { p_rows: rows });
  if (error?.code === "PGRST202" && withPlea) return { ok: false, message: "변명을 저장하려면 데이터베이스 업데이트가 필요해요." };
  if (error) return { ok: false, message: "사진 내역을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  checkOvertakesLater();
  revalidatePath("/", "layout");
  return { ok: true, message: `${data}건 ${trash ? "휴지통으로 옮겼어요." : "등록했어요."} 중복 ${rows.length - Number(data)}건은 건너뛰었어요.` };
}

export async function editEntry(fd: FormData) {
  const { supabase } = await db();
  const amount = int(fd, "amount");
  if (amount === 0 || Math.abs(amount) > 999_999_999) throw new Error("금액을 확인해 주세요.");
  await run(
    supabase.rpc("edit_entry_classified", {
      p_id: int(fd, "id"),
      p_date: date(fd),
      p_name: str(fd, "name"),
      p_amount: amount,
      p_kind: parseFixedKind(fd.get("is_fixed")),
    }),
  );
  // 고정비 체크를 바꿨을 때만 범위를 적용한다.
  const kind = parseFixedKind(fd.get("is_fixed"));
  if (fd.has("was_fixed") && kind !== parseFixedKind(fd.get("was_fixed"))) await applyFixedScope(fd, str(fd, "name"), date(fd), kind);
  back(fd, "/");
}

/** 일반 기록(+ 매달 따로 적은 회차 기록들)을 할부 하나로 바꾼다. 바뀐 기록은 휴지통으로. */
export async function convertToInstallment(fd: FormData) {
  const { supabase } = await db();
  const paid = date(fd);
  await run(supabase.rpc("convert_entry_to_installment", {
    p_id: int(fd, "id"), p_name: str(fd, "name"), p_paid_date: paid,
    p_total: int(fd, "total"), p_months: int(fd, "months"),
    p_mode: str(fd, "mode") === "lump" ? "lump" : "monthly",
    p_replace: fd.getAll("replace").map(Number).filter(Number.isSafeInteger),
  }));
  redirect(`/?date=${paid}`);
}

export async function classifyEntryAsFixed(fd: FormData) {
  const { supabase, userId } = await db();
  const { data: entry, error } = await supabase.from("entries")
    .select("id, name, amount, date, installment_id").eq("id", int(fd, "id")).eq("user_id", userId)
    .is("trashed_at", null).is("canceled_at", null).gt("counted_amount", 0).lte("date", todayKst()).maybeSingle();
  if (error || !entry) throw new Error("고정비로 바꿀 지출을 찾지 못했어요.");
  const kind = parseFixedKind(fd.get("is_fixed"));
  if (!kind) throw new Error("고정비 분류를 선택해 주세요.");
  await run(supabase.rpc("set_entry_fixed_kind", { p_id: entry.id, p_kind: kind }));
  await applyFixedScope(fd, entry.name, entry.date, kind);
  back(fd, `/fixed?date=${entry.date}&done=classified`);
}

/** 고정비 화면 '고정비에서 빼기': the record stays in the ledger, only the fixed mark goes. */
export async function removeFromFixed(fd: FormData) {
  const { supabase, userId } = await db();
  const { data: entry, error } = await supabase.from("entries")
    .select("id, name, amount, date, installment_id").eq("id", int(fd, "id")).eq("user_id", userId).maybeSingle();
  if (error || !entry) throw new Error("고정비에서 뺄 기록을 찾지 못했어요.");
  await run(supabase.rpc("set_entry_fixed_kind", { p_id: entry.id, p_kind: null }));
  back(fd, `/fixed?date=${entry.date}`);
}

export async function setPlea(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_plea", { p_id: int(fd, "id"), p_plea: str(fd, "plea") || null }));
  back(fd, "/");
}

/** Inbox cancel alert: apply it to the linked purchase, or dismiss it. */
export async function resolvePushCancel(fd: FormData) {
  const { supabase } = await db();
  const apply = str(fd, "operation") === "apply";
  await run(supabase.rpc(apply ? "apply_push_cancel" : "dismiss_push_cancel", { p_event: int(fd, "event") }));
  revalidatePath("/", "layout");
}

export async function resolveBankWithdrawal(fd: FormData) {
  const { supabase } = await db();
  const register = str(fd, "operation") === "register";
  await run(supabase.rpc("resolve_bank_withdrawal", {
    p_event: int(fd, "event"), p_register: register, p_name: str(fd, "name"), p_amount: register ? int(fd, "amount") : null,
  }));
  if (register) checkOvertakesLater();
  revalidatePath("/", "layout");
}

/** Inbox fixed tab: don't suggest this fixed cost again this month. */
export async function skipFixedCost(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.from("fixed_cost_skips").upsert(
    { name: str(fd, "fixed_name"), month: `${todayKst().slice(0, 7)}-01` },
    { onConflict: "user_id,name,month", ignoreDuplicates: true },
  ));
  revalidatePath("/", "layout");
}

/** Inbox bank tab: dismiss every checked withdrawal. */
export async function dismissBankWithdrawals(fd: FormData) {
  const { supabase } = await db();
  for (const id of fd.getAll("pick")) {
    await run(supabase.rpc("resolve_bank_withdrawal", { p_event: Number(id), p_register: false, p_name: "" }));
  }
  revalidatePath("/", "layout");
}

/** Inbox fixed tab: skip every checked fixed cost this month. */
export async function skipFixedCosts(fd: FormData) {
  const { supabase } = await db();
  const month = `${todayKst().slice(0, 7)}-01`;
  const rows = fd.getAll("pick").map((name) => ({ name: String(name), month }));
  if (rows.length) await run(supabase.from("fixed_cost_skips").upsert(rows, { onConflict: "user_id,name,month", ignoreDuplicates: true }));
  revalidatePath("/", "layout");
}

export async function resolveOverseasApproval(fd: FormData) {
  const { supabase } = await db();
  const register = str(fd, "operation") === "register";
  await run(supabase.rpc("resolve_overseas_approval", {
    p_event: int(fd, "event"), p_register: register, p_name: str(fd, "name"), p_amount: register ? int(fd, "amount") : null,
  }));
  if (register) checkOvertakesLater();
  revalidatePath("/", "layout");
}

export async function processInboxSelection(fd: FormData) {
  const { supabase, userId } = await db();
  const operation = str(fd, "operation");
  const ids = [...new Set(fd.getAll("selected").map(Number))];
  const fail = (message: string) => ({ message, completed: [] as number[] });
  if (operation !== "confirm" && operation !== "trash") return fail("처리 방법을 확인해 주세요.");
  if (!ids.length || ids.length > 100 || ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    return fail("처리할 내역을 1~100건 선택해 주세요.");
  }
  const rows = ids.map((id) => {
    const amount = str(fd, `amount-${id}`);
    return {
      id, name: str(fd, `name-${id}`), fixed: parseFixedKind(fd.get(`fixed-${id}`)), date: str(fd, `date-${id}`),
      amount: /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount) ? Number(amount.replaceAll(",", "")) : NaN,
      plea: str(fd, `plea-${id}`),
    };
  });
  if (operation === "confirm" && rows.some(({ name, date, amount, plea }) =>
    !name || name.length > 50 || !isDate(date) || !Number.isSafeInteger(amount) || amount < 1 || amount > 999_999_999 || plea.length > 160)) {
    return fail("선택한 내역의 이름, 금액, 날짜, 변명을 확인해 주세요.");
  }
  const pending = await supabase.from("entries").select("id,date,amount,plea").eq("user_id", userId)
    .eq("source", "push").eq("review_status", "pending").is("trashed_at", null).in("id", ids);
  if (pending.error) return fail("대기 내역을 확인하지 못했어요. 다시 시도해 주세요.");
  const eligible = new Map(pending.data.map((entry) => [entry.id, entry]));
  const completed: number[] = [];
  let needsUpdate = false;
  for (let i = 0; i < rows.length; i += 10) {
    const results = await Promise.allSettled(rows.slice(i, i + 10).filter(({ id }) => eligible.has(id)).map(async (row) => {
      const before = eligible.get(row.id)!;
      const changedDetails = row.date !== before.date || row.amount !== before.amount || row.plea !== (before.plea ?? "");
      const confirm = { p_id: row.id, p_name: row.name, p_kind: row.fixed };
      const { error } = operation === "trash"
        ? await supabase.rpc("set_entry_trashed", { p_id: row.id, p_trashed: true })
        : await supabase.rpc("confirm_push_entry_classified", { ...confirm, p_date: row.date, p_amount: row.amount, p_plea: row.plea });
      if (error?.code === "PGRST202" && changedDetails && operation === "confirm") needsUpdate = true;
      return error ? null : row.id;
    }));
    for (const result of results) {
      if (result.status === "fulfilled" && result.value !== null) completed.push(result.value);
    }
  }
  if (completed.length) checkOvertakesLater();
  revalidatePath("/", "layout");
  const verb = operation === "confirm" ? "등록했어요." : "휴지통으로 옮겼어요.";
  const remaining = ids.length - completed.length;
  return {
    completed,
    message: `${completed.length}건 ${verb}${remaining ? ` 처리하지 못했거나 이미 처리된 내역 ${remaining}건이 있어요.` : ""}${needsUpdate ? " 금액·날짜·변명 변경을 저장하려면 데이터베이스 업데이트가 필요해요." : ""}`,
  };
}

export async function setPushAutoConfirm(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_push_auto_confirm", { enabled: fd.get("enabled") === "on" }));
}

/** Web push: called from the settings toggle with the browser's PushSubscription JSON. */
export async function savePushSubscription(sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }) {
  const { supabase } = await db();
  const { endpoint, keys } = sub;
  if (!endpoint || !isPushEndpoint(endpoint) || !keys?.p256dh || !keys.auth) throw new Error("알림 구독 정보가 이상해요.");
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  if (error) throw new Error(error.message);
}

export async function removePushSubscription(endpoint: string) {
  const { supabase } = await db();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) throw new Error(error.message);
}

export async function setCanceled(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_entry_canceled", { p_id: int(fd, "id"), p_canceled: str(fd, "value") === "1" }));
  back(fd, "/");
}

export async function partialCancel(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("partial_cancel", { p_id: int(fd, "id"), p_amount: int(fd, "amount") }));
  back(fd, "/");
}

export async function revertPartialCancel(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("revert_partial_cancel", { p_cancel_id: int(fd, "cancel_id") }));
  back(fd, "/");
}

export async function setTrashed(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_entry_trashed", { p_id: int(fd, "id"), p_trashed: str(fd, "value") === "1" }));
  back(fd, "/");
}

// 휴지통: restore one ("one") or every checked ("pick") item. Values are "e:<entry id>" or "i:<installment id>".
export async function restoreTrashed(fd: FormData) {
  const { supabase } = await db();
  const one = str(fd, "one");
  const picks = (one ? [one] : fd.getAll("pick").map(String)).slice(0, 200);
  for (const pick of picks) {
    const [kind, id] = [pick.slice(0, 2), Number(pick.slice(2))];
    if (!Number.isSafeInteger(id) || id < 1) continue;
    if (kind === "e:") await run(supabase.rpc("set_entry_trashed", { p_id: id, p_trashed: false }));
    else if (kind === "i:") await run(supabase.rpc("set_installment_trashed", { p_id: id, p_trashed: false }));
  }
  back(fd, "/trash");
}

export async function setDayClosed(fd: FormData) {
  const { supabase, userId } = await db();
  const d = date(fd);
  await run(
    str(fd, "value") === "1"
      ? supabase.from("day_closes").insert({ date: d })
      : supabase.from("day_closes").delete().eq("user_id", userId).eq("date", d),
  );
  back(fd, `/?date=${d}`);
}

/** Home nudge: confirm one or more past record-less days as 0원 (빵원) closes. */
export async function closeDays(fd: FormData) {
  const { supabase } = await db();
  const today = todayKst();
  const days = [...new Set(fd.getAll("date").map(String))].filter((d) => isDate(d) && d < today).slice(0, 31);
  if (days.length) {
    await run(supabase.from("day_closes").upsert(days.map((d) => ({ date: d })), { onConflict: "user_id,date", ignoreDuplicates: true }));
  }
  back(fd, "/");
}

// 프로필(닉네임·사진·색)은 그룹마다 따로: 지금 보는 그룹에만 저장한다 (set_group_profile).
const isGid = (g: unknown): g is string => typeof g === "string" && /^[0-9a-f-]{36}$/.test(g);

export async function saveNickname(fd: FormData) {
  const { supabase } = await db();
  const nickname = str(fd, "nickname");
  if (nickname.length < 1 || nickname.length > 20) throw new Error("닉네임은 1~20자예요.");
  await run(supabase.rpc("set_group_profile", { gid: gidOf(fd), field: "nickname", value: nickname }));
  redirect("/settings?done=profile");
}

export async function saveAvatarUrl(url: string | null, groupId: string) {
  if (!isGid(groupId)) throw new Error("그룹을 찾지 못했어요.");
  const { supabase } = await db();
  await run(supabase.rpc("set_group_profile", { gid: groupId, field: "avatar_url", value: url }));
}

export async function saveProfileColor(color: string | null, groupId: string) {
  if ((color !== null && !isProfileColor(color)) || !isGid(groupId)) return "색상을 다시 골라 주세요.";
  const { supabase } = await db();
  const { error } = await supabase.rpc("set_group_profile", { gid: groupId, field: "profile_color", value: color?.toLowerCase() ?? null });
  if (error) return "프로필 색상을 저장하지 못했어요. 다시 시도해 주세요.";
  revalidatePath("/", "layout");
  return null;
}

/** 지금 그룹의 프로필을 내 모든 그룹(과 새 그룹 기본값)에 똑같이. */
export async function applyProfileEverywhere(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("use_group_profile_everywhere", { gid: gidOf(fd) }));
  redirect("/settings?done=everywhere");
}

export async function addFixedName(fd: FormData) {
  const { supabase } = await db();
  const name = str(fd, "name");
  if (!name) return;
  await run(supabase.from("fixed_costs").insert({ name, fixed_kind: parseFixedKind(fd.get("is_fixed")) ?? "survival" }));
}

export async function removeFixedName(fd: FormData) {
  const { supabase, userId } = await db();
  await run(supabase.from("fixed_costs").delete().eq("user_id", userId).eq("name", str(fd, "name")));
}

export async function saveMerchantAlias(fd: FormData) {
  const { supabase, userId } = await db();
  const rawMerchant = str(fd, "raw_merchant");
  const name = str(fd, "name");
  if (!rawMerchant || !name || rawMerchant.length > 50 || name.length > 50) {
    throw new Error("원래 이름과 기억할 이름을 각각 1~50자로 입력해 주세요.");
  }
  await run(supabase.from("merchant_aliases").upsert(
    { user_id: userId, raw_merchant: rawMerchant, name },
    { onConflict: "user_id,raw_merchant" },
  ));
}

export async function removeMerchantAlias(fd: FormData) {
  const { supabase, userId } = await db();
  await run(supabase.from("merchant_aliases").delete()
    .eq("user_id", userId).eq("raw_merchant", str(fd, "raw_merchant")));
}

export async function setBotImage(groupId: string, url: string | null) {
  const { supabase } = await db();
  await run(supabase.rpc("set_group_bot_image", { gid: groupId, url: url ?? "" }));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** 설정 → 탈퇴하기 → "정말 탈퇴하시겠습니까?" 확인창에서 한 번 더 눌러야 실행한다. */
export async function deleteMyAccount(fd: FormData) {
  if (str(fd, "confirm") !== "yes") redirect("/settings/delete-account");
  const { supabase, userId } = await db();
  try {
    await deleteAccount(supabase, createAdminClient(), userId);
  } catch (e) {
    console.error("account delete failed", e);
    redirect("/settings/delete-account?error=failed");
  }
  await supabase.auth.signOut();
  (await cookies()).delete(GROUP_COOKIE);
  redirect("/login?deleted=1");
}

// ---------- 할부 (부모 단위로만 변경, DB 함수가 모든 회차를 함께 바꿈) ----------
const iid = (fd: FormData) => {
  const n = Number(str(fd, "installment_id"));
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("할부를 찾지 못했어요.");
  return n;
};

export async function setInstallmentCanceled(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_installment_canceled", { p_id: iid(fd), p_canceled: str(fd, "value") === "1" }));
  back(fd, "/");
}

export async function setInstallmentTrashed(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_installment_trashed", { p_id: iid(fd), p_trashed: str(fd, "value") === "1" }));
  back(fd, "/");
}

export async function installmentPartialCancel(fd: FormData) {
  const { supabase } = await db();
  const amount = int(fd, "amount");
  if (amount <= 0) throw new Error("취소 금액을 확인해 주세요.");
  await run(supabase.rpc("installment_partial_cancel", { p_id: iid(fd), p_amount: amount }));
  back(fd, "/");
}

export async function revertInstallmentPartialCancel(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("revert_installment_partial_cancel", { p_id: iid(fd) }));
  back(fd, "/");
}

export async function setInstallmentMode(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("set_installment_mode", { p_id: iid(fd), p_mode: str(fd, "mode") === "lump" ? "lump" : "monthly" }));
  back(fd, "/");
}

export async function setInstallmentFixed(fd: FormData) {
  const { supabase } = await db();
  const kind = parseFixedKind(fd.get("is_fixed"));
  await run(supabase.rpc("set_entry_fixed_kind", { p_id: int(fd, "entry_id"), p_kind: kind }));
  if (fd.has("scope")) await applyFixedScope(fd, str(fd, "name"), date(fd), kind);
  back(fd, "/");
}

// ---------- 그룹 (여러 그룹, 화면은 고른 그룹 기준) ----------
const gidOf = (fd: FormData) => {
  const g = str(fd, "group_id");
  if (!/^[0-9a-f-]{36}$/.test(g)) throw new Error("그룹을 찾지 못했어요.");
  return g;
};
const rememberGroup = async (gid: string | null) => {
  const jar = await cookies();
  if (gid) jar.set(GROUP_COOKIE, gid, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  else jar.delete(GROUP_COOKIE);
};

export async function selectGroup(fd: FormData) {
  await rememberGroup(gidOf(fd));
  revalidatePath("/", "layout");
  back(fd, "/");
}

export async function createGroup(fd: FormData) {
  const { supabase } = await db();
  const name = str(fd, "name");
  if (name.length < 1 || name.length > 30) throw new Error("그룹 이름은 1~30자예요.");
  const { data, error } = await supabase.rpc("create_group", { group_name: name });
  if (error) throw new Error(error.message);
  await rememberGroup((data as { id: string }).id);
  revalidatePath("/", "layout");
  back(fd, "/settings");
}

export async function renameGroup(fd: FormData) {
  const { supabase } = await db();
  const name = str(fd, "name");
  if (name.length < 1 || name.length > 30) throw new Error("그룹 이름은 1~30자예요.");
  await run(supabase.rpc("rename_group", { gid: gidOf(fd), new_name: name }));
  back(fd, "/settings");
}

export async function leaveGroup(fd: FormData) {
  const { supabase } = await db();
  const gid = gidOf(fd);
  await run(supabase.rpc("leave_group", { gid }));
  if ((await cookies()).get(GROUP_COOKIE)?.value === gid) await rememberGroup(null);
  back(fd, "/settings");
}

export async function regenerateInvite(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.rpc("regenerate_invite_code", { gid: gidOf(fd) }));
  back(fd, "/settings");
}

export async function joinGroup(fd: FormData) {
  const { supabase } = await db();
  const code = str(fd, "code");
  if (!/^[0-9a-f]{12}$/.test(code)) throw new Error("초대 링크를 확인해 주세요.");
  const { data, error } = await supabase.rpc("join_group", { code });
  if (error) redirect(`/join/${code}?error=1`);
  await rememberGroup(data as string);
  revalidatePath("/", "layout");
  redirect("/");
}

const notificationIds = (fd: FormData) => {
  const ids = str(fd, "ids").split(",").map(Number);
  if (!ids.length || ids.length > 200 || !ids.every((n) => Number.isSafeInteger(n) && n > 0)) throw new Error("알림을 다시 골라 주세요.");
  return ids;
};

/** Tapping a notification: mark it read, switch to its group, then open it. */
export async function openNotification(fd: FormData) {
  const { supabase } = await db();
  const ids = notificationIds(fd);
  const { data, error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
    .in("id", ids).select("group_id");
  if (error) throw new Error(error.message);
  const gid = data?.find((n) => n.group_id)?.group_id;
  if (gid) await rememberGroup(gid);
  revalidatePath("/", "layout");
  redirect(safePath(str(fd, "href"), "/notifications"));
}

export async function deleteNotifications(fd: FormData) {
  const { supabase } = await db();
  await run(supabase.from("notifications").delete().in("id", notificationIds(fd)));
}

export async function markAllNotificationsRead() {
  const { supabase, userId } = await db();
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
    .eq("user_id", userId).is("read_at", null);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

export async function deleteAllNotifications() {
  const { supabase, userId } = await db();
  await run(supabase.from("notifications").delete().eq("user_id", userId));
}

/** Reorder presentation only; no rank recomputation or record edit history. */
export async function reorderDayEntries(day: string, ids: number[]) {
  if (!isDate(day) || !Array.isArray(ids) || ids.length < 2 ||
    ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) {
    return "순서를 다시 확인해 주세요.";
  }
  const { supabase } = await db();
  const { error } = await supabase.rpc("reorder_day_entries", { p_day: day, p_ids: ids });
  if (error) return "기록이 바뀌었거나 순서를 저장하지 못했어요. 다시 시도해 주세요.";
  revalidatePath("/", "layout");
  return null;
}
