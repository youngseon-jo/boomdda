import Link from "next/link";
import { session } from "@/lib/data";
import { loadSearchMatches } from "@/lib/feed-search-data";
import { originalFeedPath, searchOptions, searchUserIds } from "@/lib/feed-search";
import { groupByPersonDay, todayKst, won } from "@/lib/ledger";
import { profileTint } from "@/lib/profile-colors";
import { Avatar } from "@/components/avatar";
import { FeedSearchForm } from "@/components/feed-search-form";
import { fixedKindLabel } from "@/lib/fixed-kind";

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp("(" + escaped + ")", "gi"));
  return parts.map((part, index) => index % 2
    ? <mark key={index} className="rounded-sm bg-lime px-0.5 text-inherit">{part}</mark>
    : part);
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const s = await session();
  const options = searchOptions(await searchParams, todayKst());
  const { data, error } = await s.supabase.from("group_members").select("user_id,nickname,avatar_url,profile_color").eq("group_id", s.group.id);
  if (error) throw error;
  const members = data ?? [];
  const friends = members.filter(member => member.user_id !== s.userId);
  const ids = searchUserIds(options.scope, s.userId, members.map(member => member.user_id), options.who);
  const result = await loadSearchMatches(s.supabase, ids, options);
  const cards = groupByPersonDay(result.entries);
  const byId = new Map(members.map(member => [member.user_id, member]));
  const home = new URLSearchParams({ date: options.date });
  if (options.scope === "mine") home.set("feed", "mine");
  if (options.scope === "friends" || options.scope === "person") home.set("feed", "friend");
  if (options.scope === "person" && ids.length) home.set("who", options.who);
  const searchHref = (overrides: Record<string, string> = {}) => {
    const params = new URLSearchParams({ date: options.date, q: options.q, scope: options.scope, period: options.period,
      ...(options.who ? { who: options.who } : {}), ...(options.period === "custom" ? { from: options.from, to: options.to } : {}), ...overrides });
    return `/search?${params}`;
  };
  return <main className="grid gap-3 pt-4">
    <header className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1">
        <Link href={`/?${home}#spending-feed`} aria-label="피드로 돌아가기" className="grid size-10 shrink-0 place-items-center text-2xl text-green-deep">‹</Link>
        <h1 className="text-xl font-black">지출 검색</h1>
      </div>
      <span className="max-w-[45%] truncate rounded-full border border-line bg-card px-3 py-2 text-xs font-bold text-muted">{s.group.name}</span>
    </header>
    <FeedSearchForm key={searchHref({ before: "" })} options={options} friends={friends} />
    {!options.q ? <p className="rounded-xl border border-line bg-card p-5 text-center text-sm text-muted">찾고 싶은 항목 이름이나 변명을 입력해 주세요.</p>
      : !options.valid ? <p role="alert" className="text-sm font-bold text-red">시작일과 종료일을 확인해 주세요.</p>
      : options.scope === "person" && !ids.length ? <p className="rounded-xl border border-line bg-card p-5 text-center text-sm text-muted">검색할 친구를 골라 주세요.</p>
      : <>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="text-base font-black">검색 결과 {result.count.toLocaleString("ko-KR")}건</h2><p className="text-xs text-muted">일치한 기록의 합계 {won(result.total)}</p></div>
          <span className="text-xs font-bold text-muted">최신순</span>
        </div>
        {!cards.length && <div className="rounded-xl border border-line bg-card p-5 text-center">
          <p className="font-bold">일치하는 기록이 없어요.</p>
          <p className="mt-1 text-sm text-muted">검색어나 사람 필터를 바꿔 보세요.</p>
          {options.period !== "all" && <Link href={searchHref({ period: "all" })} className="mt-3 inline-block rounded-lg border border-lime-line bg-lime px-3 py-2 text-sm font-bold">전체 기간에서 검색</Link>}
        </div>}
        {cards.map(card => {
          const member = byId.get(card.userId);
          return <article key={card.userId + card.date} className="overflow-hidden rounded-[15px] border border-line bg-card">
            <header className="flex min-w-0 items-center gap-2.5 border-b border-line bg-chip-on px-3 py-3" style={member?.profile_color ? { backgroundColor: profileTint(member.profile_color, 44) } : undefined}>
              <Avatar url={member?.avatar_url ?? null} seed={card.userId} size={36} />
              <div className="min-w-0 flex-1"><strong className="block break-words font-extrabold text-green-deep">{member?.nickname ?? "그룹원"}{card.userId === s.userId && <small className="ml-1 inline-block text-xs text-muted">나</small>}</strong><small className="text-xs text-muted">{card.date.replaceAll("-", ".")} · {card.items.length}건</small></div>
              <div className="shrink-0 text-right"><small className="block text-[11px] text-muted">검색 합계</small><strong className="text-base font-black tabular-nums text-green-deep">{won(card.items.reduce((sum, row) => sum + row.counted_amount, 0))}</strong></div>
            </header>
            <ul className="divide-y divide-line px-3">
              {card.items.map(entry => <li key={entry.id}>
                <Link href={originalFeedPath(entry, s.userId)} aria-label={`${entry.name} 원문 보기`} className="block py-3">
                  <div className="flex items-baseline gap-2">
                    <strong className="min-w-0 flex-1 break-words"><span className={entry.canceled_at ? "line-through text-muted" : ""}><Highlight text={entry.name} query={options.q} /></span>
                      {entry.fixed_kind && <small data-fixed-kind={entry.fixed_kind} className="fixed-kind-label ml-1 rounded-full border px-1.5 text-[10px]">{fixedKindLabel(entry.fixed_kind)}</small>}
                      {entry.review_status === "pending" && <small className="ml-1 text-[11px] text-wait">등록 대기</small>}
                      {entry.canceled_at && <small className="ml-1 text-[10px] text-red">취소됨</small>}
                      {!entry.canceled_at && !entry.installment && entry.counted_amount !== entry.amount && <small className="ml-1 text-[10px] text-red">부분 취소</small>}
                    </strong>
                    <span className="shrink-0 font-bold tabular-nums">{won(entry.counted_amount)}</span><span aria-hidden className="text-muted">›</span>
                  </div>
                  {entry.plea && <p className="mt-1 border-l-2 border-line pl-2 text-xs text-muted"><b className="mr-1">최후의 변명</b><Highlight text={entry.plea} query={options.q} /></p>}
                </Link>
              </li>)}
            </ul>
          </article>;
        })}
        {(result.next || options.before) && <div className="flex gap-2">
          {options.before && <Link href={searchHref()} className="grid min-h-11 flex-1 place-items-center rounded-lg border border-line bg-card text-sm font-bold">첫 결과</Link>}
          {result.next && <Link href={searchHref({ before: result.next })} className="grid min-h-11 flex-1 place-items-center rounded-lg border border-lime-line bg-lime text-sm font-bold">다음 결과 보기</Link>}
        </div>}
      </>}
  </main>;
}
