import Link from "next/link";
import { headers } from "next/headers";
import { loadMonth, pickDate } from "@/lib/data";
import { won } from "@/lib/ledger";
import { lastMonth, previewSeason, seasonMonth, seasonResult, type SeasonRow } from "@/lib/season";
import { Avatar } from "@/components/avatar";
import { SeasonExportButtons } from "@/components/season-export-buttons";
import { LiveSeasonRefresh } from "@/components/live-season-refresh";
import { remindSeasonMember } from "./actions";

const names = (rows: SeasonRow[]) => rows.map((r) => r.nickname).join(", ");
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default async function SeasonPage({ searchParams }: PageProps<"/season">) {
  const sp = await searchParams;
  const today = await pickDate(undefined);
  const newest = lastMonth(today);
  const live = sp.live === "1";
  const month = live ? today.slice(0, 7) : seasonMonth(sp.month, newest);
  const m = await loadMonth(`${month}-01`);
  const preview = process.env.NODE_ENV === "development" && sp.preview === "1";
  const season = preview ? previewSeason(month) : seasonResult(m.members, m.entries, m.groupCloses, month, live ? today : undefined);
  const h = await headers();
  const shareUrl = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}/`;
  const reminder = typeof sp.reminder === "string" ? ({
    sent: "마감 독촉을 보냈어요.",
    inbox: "친구의 붐따 알림함에 마감 독촉을 남겼어요.",
    already: "이 친구에게는 오늘 이미 독촉을 보냈어요.",
    unavailable: "이미 마감했거나 알림을 보낼 수 없는 멤버예요.",
    failed: "알림을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    preview: preview ? "미리보기에서 독촉 버튼을 눌렀어요." : null,
  } as Record<string, string>)[sp.reminder] : null;
  const label = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
  const titles = [
    ["👑", "절약왕", season.saver],
    ["🍞", "빵원왕", season.bbangwonKing],
    ["💸", "거지..될거야?", season.last],
  ] as const;

  return (
    <main className="pt-4">
      {live && <LiveSeasonRefresh />}
      <nav aria-label="시즌 결과 선택" className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-soft p-1 text-sm font-bold">
        <Link href="/season" aria-current={!live ? "page" : undefined} className={`rounded-lg py-2.5 text-center ${!live ? "bg-card shadow-sm" : "text-muted"}`}>지난달 시즌 결과</Link>
        <Link href="/season?live=1" aria-current={live ? "page" : undefined} className={`rounded-lg py-2.5 text-center ${live ? "bg-card shadow-sm" : "text-muted"}`}>실시간 순위 경쟁</Link>
      </nav>
      <div className="flex items-center justify-between gap-2">
        {live ? <span className="size-10" /> : <Link href={`/season?month=${shift(month, -1)}`} aria-label="이전 달" className="grid size-10 place-items-center rounded-full text-lg">‹</Link>}
        <h1 className="text-center text-xl font-black">{label} {live ? "실시간 순위 경쟁" : "시즌 결과"}<small className="block text-[13px] font-bold text-muted">{preview ? "예시 그룹 · 미리보기" : m.group.name}</small></h1>
        {!live && month < newest
          ? <Link href={`/season?month=${shift(month, 1)}`} aria-label="다음 달" className="grid size-10 place-items-center rounded-full text-lg">›</Link>
          : <span className="size-10" />}
      </div>

      <section aria-label="칭호" className="mt-4 grid grid-cols-3 gap-2">
        {titles.map(([icon, title, rows]) => (
          <div key={title} className="grid min-w-0 content-start justify-items-center gap-1 rounded-[14px] border border-line bg-card px-2 py-3 text-center">
            <span aria-hidden className="text-2xl">{icon}</span>
            <strong className="text-[12px] text-muted">{title}</strong>
            <span className="text-sm font-black [overflow-wrap:anywhere]">{rows.length ? names(rows) : "없음"}</span>
          </div>
        ))}
      </section>

      <p className="mt-3 rounded-[14px] bg-hero px-3 py-2.5 text-sm font-bold text-hero-ink">🤖 {season.line}</p>

      {season.rows.length === 0 && <p className="mt-3 text-sm text-muted">아직 마감한 그룹원이 없어요.</p>}
      {season.rows.length > 0 && <ol aria-label="순위" className="mt-3 overflow-hidden rounded-[14px] border border-line bg-card">
        {season.rows.map((r) => (
          <li key={r.userId} className={`flex items-center gap-2.5 border-b border-line px-3 py-2.5 last:border-b-0 ${r.userId === m.userId ? "bg-soft" : ""}`}>
            <span className="w-12 shrink-0 text-sm font-black tabular-nums">{r.tied ? "공동 " : ""}{r.rank}등</span>
            <Avatar url={r.avatarUrl} seed={r.userId} />
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{r.nickname}{r.midJoin && <small className="ml-1 text-muted">중간 참가</small>}</span>
            <span className="text-right text-sm font-bold tabular-nums">{won(r.total)}<small className="block text-[11px] font-normal text-muted">빵원 {r.bbangwon}일</small></span>
          </li>
        ))}
      </ol>}

      {season.unfinished.length > 0 && (
        <section className="mt-4 rounded-[14px] border border-line bg-card p-3">
          <h2 className="text-sm font-black">마감 대기</h2>
          {live && <p className="mt-1 text-xs text-muted">어제까지 확인되지 않은 날짜예요.</p>}
          <ul className="mt-2 grid gap-2">
            {season.unfinished.map((person) => (
              <li key={person.userId} className="flex items-center justify-between gap-2 border-b border-line pb-2 text-sm last:border-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><Avatar url={person.avatarUrl} seed={person.userId} size={28} /><strong>{person.nickname}</strong><span className="text-xs text-muted">{person.missingDates.length}일 미마감</span></div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{person.missingDates.map((date) => `${Number(date.slice(8))}일`).join(" · ")}</p>
                </div>
                {person.userId === m.userId ? (
                  <Link href={`/?date=${person.missingDates[0] ?? `${month}-01`}`} className="shrink-0 py-2 font-bold">기록 확인</Link>
                ) : preview ? (
                  <form className="shrink-0">
                    <input type="hidden" name="month" value={month} />
                    <input type="hidden" name="preview" value="1" />
                    {live && <input type="hidden" name="live" value="1" />}
                    <button name="reminder" value="preview" className="min-h-10 rounded-lg border border-line px-3 font-bold">마감 독촉 보내기</button>
                  </form>
                ) : (
                  <form action={remindSeasonMember.bind(null, month, person.userId)} className="shrink-0">
                    <button className="min-h-10 rounded-lg border border-line px-3 font-bold">마감 독촉 보내기</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {typeof reminder === "string" && <p role="status" className="mt-3 text-sm text-muted">{reminder}</p>}

      <div className="mt-4 grid gap-1.5">
        <SeasonExportButtons shareUrl={shareUrl} month={month} groupId={m.group.id} preview={preview} live={live} />
        <p className="text-center text-xs text-muted">친구는 링크에서 붐따를 시작하고 자기 그룹을 만들 수 있어요.</p>
      </div>
    </main>
  );
}
