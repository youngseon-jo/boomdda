import { headers } from "next/headers";
import { ENTRY_COLS, session, type Entry } from "@/lib/data";
import { InboxReview } from "./inbox-review";
import { addEntry, dismissBankWithdrawals, resolveBankWithdrawal, resolveOverseasApproval, resolvePushCancel, skipFixedCost, skipFixedCosts } from "../actions";
import { PickedSubmit, SelectAll } from "@/components/select-all";
import { Chevron } from "@/components/chevron";
import { TrashIcon } from "@/components/trash-icon";
import { FixedKindSelect } from "@/components/fixed-scope-preview";
import { todayKst, won } from "@/lib/ledger";
import { loadDueFixed } from "@/lib/fixed-due";
import Link from "next/link";
import { cardAlertsState } from "@/lib/app-release";
import { CardAlertSettings } from "@/components/card-alert-settings";

const TABS = [["card", "카드"], ["bank", "은행"], ["fixed", "고정비"]] as const;
type Tab = (typeof TABS)[number][0];

/** "전체 선택" + one button; the cards' checkboxes join this form with `form={id}`. */
function BulkBar({ id, action, label }: { id: string; action: (fd: FormData) => Promise<void>; label: string }) {
  return (
    <form id={id} action={action} className="mt-3 flex items-center justify-between gap-2">
      <SelectAll name="pick" label="전체 선택" />
      <PickedSubmit name="pick" label={label} />
    </form>
  );
}

const pick = "size-5 shrink-0";

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const s = await session();
  const sp = await searchParams;
  const agent = (await headers()).get("user-agent");
  // Only the card-alerts Android app can open its native app picker.
  const nativeHref = agent?.includes("BoomddaAndroid/2") ? `/settings/native-card-alerts?user=${s.userId}` : null;
  const disconnected = nativeHref !== null && cardAlertsState(agent) === "off";
  const { data: push } = await s.supabase.from("webhook_tokens").select("auto_confirm").eq("user_id", s.userId).maybeSingle();
  const { data, count, error } = await s.supabase.from("entries").select(ENTRY_COLS, { count: "exact" })
    .eq("user_id", s.userId).eq("source", "push").eq("review_status", "pending").is("trashed_at", null)
    .order("date", { ascending: false }).order("id", { ascending: false }).limit(100);
  if (error) throw error;
  const items = (data ?? []) as unknown as Entry[];
  const alerts = items.length
    ? await s.supabase.from("push_events").select("entry_id,suspected_duplicate").eq("user_id", s.userId)
      .in("entry_id", items.map((entry) => entry.id))
    : { data: [], error: null };
  if (alerts.error) throw alerts.error;
  const suspects = new Set(alerts.data?.filter((alert) => alert.suspected_duplicate).map((alert) => alert.entry_id));
  const cancels = await s.supabase.from("push_events").select("id,amount,merchant,target_entry_id,received_at")
    .eq("user_id", s.userId).eq("kind", "cancel").is("resolved_at", null).order("id", { ascending: false }).limit(50);
  if (cancels.error) throw cancels.error;
  const targetIds = cancels.data.flatMap(({ target_entry_id }) => target_entry_id ? [target_entry_id] : []);
  const targets = targetIds.length
    ? await s.supabase.from("entries").select("id,name,date,counted_amount,canceled_at,trashed_at").in("id", targetIds)
    : { data: [], error: null };
  if (targets.error) throw targets.error;
  const targetById = new Map(targets.data.map((entry) => [entry.id, entry]));
  const withdrawals = await s.supabase.from("push_events").select("id,amount,merchant,posted_at,received_at", { count: "exact" })
    .eq("user_id", s.userId).eq("kind", "withdrawal").is("resolved_at", null).order("id", { ascending: false }).limit(50);
  if (withdrawals.error) throw withdrawals.error;
  const overseas = await s.supabase.from("push_events").select("id,merchant,posted_at,received_at", { count: "exact" })
    .eq("user_id", s.userId).eq("kind", "overseas").is("resolved_at", null).order("id", { ascending: false }).limit(50);
  if (overseas.error) throw overseas.error;
  const dueFixed = (await loadDueFixed(s.supabase, s.userId)).get(s.userId) ?? [];
  const counts: Record<Tab, number> = {
    fixed: dueFixed.length,
    card: (count ?? items.length) + cancels.data.length + (overseas.count ?? overseas.data.length),
    bank: withdrawals.count ?? withdrawals.data.length,
  };
  const requested = TABS.find(([key]) => key === sp.tab)?.[0];
  const tab: Tab = requested ?? TABS.find(([key]) => counts[key] > 0)?.[0] ?? "card";
  const awaiting = dueFixed.length + (count ?? items.length) + cancels.data.length + (withdrawals.count ?? withdrawals.data.length)
    + (overseas.count ?? overseas.data.length);
  const [fixed, aliases] = items.length ? await Promise.all([
    s.supabase.from("fixed_costs").select("name,fixed_kind").eq("user_id", s.userId),
    s.supabase.from("merchant_aliases").select("raw_merchant,name").eq("user_id", s.userId),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  if (fixed.error || aliases.error) throw new Error("기록 설정을 불러오지 못했어요.");

  return (
    <main className="pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-black">수신함</h1>
        <span className="flex items-center gap-1">
          <span className={`text-[13px] ${awaiting > 0 ? "font-extrabold text-wait" : "text-muted"}`}>등록 대기 {awaiting}건</span>
          <CardAlertSettings nativeHref={nativeHref} autoConfirm={push?.auto_confirm ?? null} />
        </span>
      </div>
      {disconnected && nativeHref && (
        <a href={nativeHref} className="mt-2 block rounded-lg bg-red/10 px-3 py-2.5 text-sm font-bold text-red">
          카드사 앱 연결을 확인해 주세요! ›
        </a>
      )}
      <p className="mt-1 text-[13px] text-muted">
        {awaiting ? "처리할 내역을 체크해 주세요." : "등록을 기다리는 카드 알림이 없어요."}
      </p>
      <nav aria-label="수신함 종류" className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-soft p-1">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`/inbox?tab=${key}`} replace aria-current={tab === key ? "page" : undefined}
            className={`flex min-h-10 items-center justify-center gap-1 rounded-lg text-sm font-bold ${tab === key ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
            {label}
            {counts[key] > 0 && <span className="rounded-full bg-red px-1.5 text-[11px] leading-4 text-white tabular-nums">{counts[key]}</span>}
          </Link>
        ))}
      </nav>
      {tab === "fixed" && (dueFixed.length ? <>
        <p className="mt-3 text-[13px] text-muted">지난달 이맘때 낸 고정비예요. 금액·날짜를 확인하고 등록해 주세요.</p>
        <BulkBar id="bulk-fixed" action={skipFixedCosts} label="선택한 항목 이번 달 건너뛰기" />
        {dueFixed.map((item) => (
          <form key={item.name} action={addEntry} className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2 rounded-[10px] border border-line bg-card p-3">
            <input type="hidden" name="back" value="/inbox?tab=fixed" />
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" name="pick" value={item.name} form="bulk-fixed" className={pick} />
              📌 {item.name} · 지난달 <span className="tabular-nums">{won(item.amount)}</span>
            </label>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9.5rem)] gap-2">
              <label className="grid min-w-0 gap-1 text-sm font-semibold">
                항목 이름
                <input name="name" defaultValue={item.name} maxLength={50} required className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-card px-3" />
              </label>
              <label className="grid min-w-0 gap-1 text-sm font-semibold">
                날짜
                <input name="date" type="date" defaultValue={item.date} required className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-card px-2" />
              </label>
            </div>
            <label className="grid gap-1 text-sm font-semibold">
              금액
              <input name="amount" inputMode="numeric" defaultValue={item.amount.toLocaleString("ko-KR")} required className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-card px-3 tabular-nums" />
            </label>
            <FixedKindSelect initial={item.fixed_kind} required />
            <input type="hidden" name="fixed_name" value={item.name} />
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <button className="min-h-10 rounded-[10px] bg-chip-on px-3 text-sm font-bold">고정비로 등록</button>
              <button formAction={skipFixedCost} formNoValidate className="min-h-10 rounded-[10px] border border-line px-3 text-sm font-bold">이번 달 건너뛰기</button>
            </div>
          </form>
        ))}
      </> : <p className="mt-6 text-center text-sm text-muted">이번 달 고정비는 다 등록했어요.</p>)}
      {tab === "card" && <>
      {cancels.data.map((alert) => {
        const target = alert.target_entry_id ? targetById.get(alert.target_entry_id) : undefined;
        const live = target && !target.canceled_at && !target.trashed_at;
        const partial = live && alert.amount < target.counted_amount;
        return (
          <form key={alert.id} action={resolvePushCancel} className="mt-3 grid gap-2 rounded-[10px] border border-red/30 bg-red/5 p-3">
            <input type="hidden" name="event" value={alert.id} />
            <p className="text-sm font-bold [overflow-wrap:anywhere]">↩ 결제 취소 · {alert.merchant ?? "가맹점 미확인"} · <span className="tabular-nums">{won(alert.amount)}</span></p>
            <p className="text-[13px] text-muted">
              {live ? `${Number(target.date.slice(5, 7))}월 ${Number(target.date.slice(8))}일 ‘${target.name}’ ${won(target.counted_amount)} 결제와 연결했어요.${partial ? " 일부 금액만 취소돼요." : ""}`
                : "연결할 결제를 찾지 못했어요. 기록에서 직접 취소해 주세요."}
            </p>
            <div className="flex flex-wrap gap-2">
              {live && <button name="operation" value="apply" className="min-h-10 rounded-[10px] bg-red px-3 text-sm font-bold text-white">{partial ? "부분 취소 처리" : "원래 결제 취소 처리"}</button>}
              <button name="operation" value="dismiss" className="min-h-10 rounded-[10px] border border-line bg-card px-3 text-sm font-bold">무시</button>
            </div>
          </form>
        );
      })}
      </>}
      {tab === "bank" && withdrawals.data.length > 0 && <BulkBar id="bulk-bank" action={dismissBankWithdrawals} label="선택한 항목 지우기" />}
      {tab === "bank" && (withdrawals.data.length ? withdrawals.data.map((alert) => (
        <form key={alert.id} action={resolveBankWithdrawal} className="mt-2 rounded-[10px] border border-line bg-card p-2.5">
          <input type="hidden" name="event" value={alert.id} />
          {/* collapsed like card rows; the checkbox and trash button keep their own clicks inside <summary> */}
          <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <label className="-m-3 grid size-11 shrink-0 place-items-center"><input type="checkbox" name="pick" value={alert.id} form="bulk-bank" aria-label={`${alert.merchant ?? "은행 출금"} 선택`} className={pick} /></label>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{alert.merchant ?? "은행 출금"}</span>
            <span className="shrink-0 text-sm font-bold tabular-nums">{won(alert.amount)}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums">{todayKst(new Date(alert.posted_at ?? alert.received_at)).slice(5).replace("-", ".")}</span>
            <Chevron className="shrink-0 text-muted group-open:rotate-180" />
            <button name="operation" value="dismiss" formNoValidate aria-label={`${alert.merchant ?? "은행 출금"} 지우기`} title="지우기"
              className="grid size-10 shrink-0 place-items-center rounded-lg bg-red/10 text-red hover:bg-red/20"><TrashIcon /></button>
          </summary>
          <div className="mt-2 grid gap-2">
          <p className="text-[13px] text-muted">실제 지출이면 이름·금액을 확인하고 등록해 주세요.</p>
          <label className="grid gap-1 text-sm font-semibold">
            항목 이름
            <input name="name" defaultValue={alert.merchant ?? "은행 출금"} maxLength={50} required className="min-h-10 rounded-lg border border-line bg-card px-3" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            금액
            <input name="amount" inputMode="numeric" pattern="[0-9,]*[1-9][0-9,]*" defaultValue={alert.amount.toLocaleString("ko-KR")} required className="min-h-10 rounded-lg border border-line bg-card px-3 tabular-nums" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button name="operation" value="register" className="min-h-10 rounded-[10px] bg-chip-on px-3 text-sm font-bold">지출로 등록</button>
          </div>
          </div>
          </details>
        </form>
      )) : <p className="mt-6 text-center text-sm text-muted">검토할 은행 출금이 없어요.</p>)}
      {tab === "card" && <>
      {overseas.data.map((alert) => (
        <form key={alert.id} action={resolveOverseasApproval} className="mt-3 grid gap-2 rounded-[10px] border border-line bg-card p-3">
          <input type="hidden" name="event" value={alert.id} />
          <p className="text-sm font-bold">해외 승인 · <span className="tabular-nums">{alert.merchant}</span> · {todayKst(new Date(alert.posted_at ?? alert.received_at))}</p>
          <p className="text-[13px] text-muted">원화 금액을 입력해 주세요. 등록 전까지는 0원이라 합계에 안 들어가요.</p>
          <label className="grid gap-1 text-sm font-semibold">
            항목 이름
            <input name="name" maxLength={50} required placeholder="예: 넷플릭스" className="min-h-10 rounded-lg border border-line bg-card px-3" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            원화 금액
            <input name="amount" inputMode="numeric" pattern="[0-9,]*[1-9][0-9,]*" required placeholder="카드 명세서의 원화 금액" className="min-h-10 rounded-lg border border-line bg-card px-3 tabular-nums" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button name="operation" value="register" className="min-h-10 rounded-[10px] bg-chip-on px-3 text-sm font-bold">지출로 등록</button>
            <button name="operation" value="dismiss" formNoValidate className="min-h-10 rounded-[10px] border border-line px-3 text-sm font-bold">무시</button>
          </div>
        </form>
      ))}
      {counts.card + counts.bank > items.length + cancels.data.length + withdrawals.data.length + overseas.data.length && <p className="mt-1 text-sm text-muted">최근 내역만 표시 중이에요.</p>}
      {counts.card === 0 && <p className="mt-6 text-center text-sm text-muted">등록을 기다리는 카드 알림이 없어요.</p>}
      <InboxReview aliases={aliases.data ?? []} fixedNames={fixed.data ?? []}
        items={items.map(({ id, date, name, amount, fixed_kind, plea }) => ({
        id, date, name, amount, fixed_kind, plea, duplicate: suspects.has(id),
      }))} />
      </>}
    </main>
  );
}
