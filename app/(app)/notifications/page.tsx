import Image from "next/image";
import { session } from "@/lib/data";
import { groupNotifications, timeAgo, type NotificationRow } from "@/lib/notifications";
import { addMonths, todayKst } from "@/lib/ledger";
import { TrashIcon } from "@/components/trash-icon";
import { deleteAllNotifications, deleteNotifications, markAllNotificationsRead, openNotification } from "../actions";
import { DeleteAllButton } from "./delete-all-button";
import { AppBadge } from "@/components/app-badge";

const ICON = { reaction: "💬", rank: "🏆", close: "🌙" } as const;

const Reaction = ({ value }: { value: string }) => value.startsWith("custom:")
  ? <Image unoptimized src={`/api/group-emoji/${value.slice(7)}`} width={20} height={20} className="size-5 object-contain" alt="" />
  : <span>{value}</span>;

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const { supabase, userId, group } = await session();
  const sp = await searchParams;
  const [{ data, error }, unread] = await Promise.all([
    supabase.rpc("my_notifications"),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
  ]);
  if (unread.error) throw unread.error;
  if (error) throw error;
  const lines = groupNotifications((data ?? []) as NotificationRow[]);
  const preview = process.env.NODE_ENV === "development" && sp.preview === "season-rank";
  const seasonMonth = addMonths(todayKst().slice(0, 7) + "-01", -1).slice(0, 7);
  const unreadCount = lines.filter((n) => n.unread).length;
  return (
    <main className="pt-4">
      <AppBadge count={unreadCount} />
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-xl font-black">알림</h1>
        {lines.length > 0 && <div className="flex shrink-0 items-center gap-2">
          <form action={markAllNotificationsRead}>
            <button disabled={!unread.count} className="min-h-10 rounded-lg border border-line bg-card px-3 text-sm font-bold disabled:opacity-45">전체 읽음</button>
          </form>
          <form action={deleteAllNotifications}><DeleteAllButton /></form>
        </div>}
      </div>
      {preview && <div className="mb-2 rounded-xl border border-lime-line bg-[#f3f7e6] px-3 py-2.5">
        <p className="mb-1 text-xs text-muted">미리보기 · 실제 알림은 발송하지 않았어요.</p>
        <a href={`/season?month=${seasonMonth}`} className="flex items-start gap-2.5 text-left">
          <span aria-hidden className="text-lg leading-6">🏆</span>
          <span className="grid gap-0.5"><strong className="text-sm">{Number(seasonMonth.slice(0, 4))}년 {Number(seasonMonth.slice(5, 7))}월 시즌 순위가 바뀌었어요!</strong><span className="text-xs text-muted">‘{group.name}’의 지출 기록이 변경됐어요. 시즌 결과를 다시 확인해 보세요.</span><small className="text-xs text-muted">방금 · 안 읽음</small></span>
        </a>
      </div>}
      {lines.length === 0 && !preview && <p className="rounded-xl border border-line bg-card px-3 py-6 text-center text-sm text-muted">아직 알림이 없어요.</p>}
      <ul className="grid gap-1.5">
        {lines.map((n) => (
          <li key={n.key} className={`flex items-stretch rounded-xl border ${n.unread ? "border-lime-line bg-[#f3f7e6]" : "border-line bg-card"}`}>
            <form action={openNotification} className="min-w-0 flex-1">
              <input type="hidden" name="ids" value={n.ids.join(",")} />
              <input type="hidden" name="href" value={n.href ?? "/notifications"} />
              <button className="flex min-h-14 w-full items-start gap-2.5 px-3 py-2.5 text-left">
                <span aria-hidden className="text-lg leading-6">{ICON[n.kind]}</span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className={`text-sm [overflow-wrap:anywhere] ${n.unread ? "font-bold" : ""}`}>{n.text}</span>
                  {n.detail && <span className="text-xs whitespace-pre-line text-muted">{n.detail}</span>}
                  {n.values.length > 0 && <span className="flex flex-wrap items-center gap-1 text-base">{n.values.map((v) => <Reaction key={v} value={v} />)}</span>}
                  <small className="text-xs text-muted">{timeAgo(n.createdAt)}{n.unread ? " · 안 읽음" : ""}</small>
                </span>
              </button>
            </form>
            <form action={deleteNotifications}>
              <input type="hidden" name="ids" value={n.ids.join(",")} />
              <button aria-label="이 알림 지우기" className="grid h-full min-h-14 w-11 place-items-center text-muted"><TrashIcon /></button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
