import Link from "next/link";
import { Avatar, BotFace } from "@/components/avatar";
import { BbangwonCard } from "@/components/bbangwon-card";
import { BbangwonStamp } from "@/components/bbangwon-stamp";
import { Chevron } from "@/components/chevron";
import { installmentTag } from "@/lib/installments";
import { DateWheel } from "@/components/date-wheel";
import { HomeCalendar, type DayCell } from "@/components/home-calendar";
import { loadMonth, pickDate, type Entry } from "@/lib/data";
import { addMonths, groupByPersonDay, isBbangwon, missingDays, monthGridDates, mustPlead, pleaTargets, rankLabel, recordAfterRemoval, todayKst, won } from "@/lib/ledger";
import { closeDays, selectGroup } from "./actions";
import { botLine, botSlot, isNagEligible } from "@/lib/bot-lines";
import { RecordReactionPicker } from "@/components/record-reaction-picker";
import { FeedMenuDismiss } from "@/components/feed-menu-dismiss";
import { FixedScopeButton } from "@/components/fixed-scope-preview";
import { BbangwonPraise } from "@/components/bbangwon-praise";
import type { DayReaction, EntryReaction, GroupEmoji } from "@/lib/group-reactions";
import { PROFILE_COLORS, profileTint } from "@/lib/profile-colors";
import { SwipeMonth } from "@/components/swipe-month";
import { AppBadge } from "@/components/app-badge";
import { groupNotifications, type NotificationRow } from "@/lib/notifications";
import { ReorderableFeedItems } from "@/components/reorderable-feed-items";
import { SearchIcon } from "@/components/search-icon";
import { ReactionFeedFocus } from "@/components/reaction-feed-focus";

export default async function Home({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  const date = await pickDate(sp.date);
  const reactionTarget = sp.feed === "mine" && typeof sp.reaction === "string" &&
    /^(?:record-\d+|bbangwon-\d{4}-\d{2}-\d{2})$/.test(sp.reaction) ? sp.reaction : null;
  const searchFocus = typeof sp.focus === "string" && /^record-\d+$/.test(sp.focus) ? sp.focus : null;
  const m = await loadMonth(date);
  const [emojiResult, reactionResult, entryReactionResult, notificationResult] = await Promise.all([
    m.supabase.from("group_emojis").select("id, name, uploader").eq("group_id", m.group.id).order("name"),
    m.supabase.rpc("month_day_reactions", { gid: m.group.id, from_day: m.from, to_day: m.to }),
    m.supabase.rpc("month_entry_reactions", { gid: m.group.id, from_day: m.from, to_day: m.to }),
    m.supabase.rpc("my_notifications"),
  ]);
  const emojis: GroupEmoji[] = emojiResult.data ?? [];
  const reactions = new Map<string, DayReaction[]>();
  for (const reaction of (reactionResult.data ?? []) as DayReaction[]) {
    const key = `${reaction.target_user_id}|${reaction.day}`;
    if (!reactions.has(key)) reactions.set(key, []);
    reactions.get(key)!.push(reaction);
  }
  const entryReactions = new Map<number, EntryReaction[]>();
  for (const reaction of (entryReactionResult.data ?? []) as EntryReaction[]) {
    const sameEntry = entryReactions.get(reaction.entry_id);
    if (sameEntry) sameEntry.push(reaction);
    else entryReactions.set(reaction.entry_id, [reaction]);
  }
  const byId = new Map(m.members.map((x) => [x.userId, x]));
  const feedMode = sp.feed === "mine" ? "mine" : sp.feed === "friend" ? "friend" : "all";
  const friends = m.members.filter((x) => x.userId !== m.userId);
  const who = feedMode === "friend" && typeof sp.who === "string" && friends.some((f) => f.userId === sp.who) ? sp.who : null;
  const subject = byId.get(who ?? m.userId);
  const me = m.board.find((member) => member.userId === m.userId);
  const subjectRank = m.board.find((member) => member.userId === (who ?? m.userId));
  const n = m.board.length;
  const leader = m.board[0];
  const rankComparison = subjectRank && leader && subjectRank.rank > 1
    ? `${leader.tied ? "공동 1위" : "1위"}와 ${won(subjectRank.total - leader.total)} 차이`
    : null;
  // 선두와 바로 앞의 다른 순위를 각각 비교한다.
  const ahead = subjectRank ? m.board.filter((r) => r.total < subjectRank.total).at(-1) : undefined;
  const nearComparison = subjectRank && ahead
    ? `${ahead.tied ? "공동 " : ""}${ahead.rank}위와 ${won(subjectRank.total - ahead.total)} 차이`
    : null;

  const mine = m.entries.filter((e) => e.user_id === m.userId);
  const subjectEntries = who ? m.entries.filter((e) => e.user_id === who) : mine;
  const subjectClosed = who ? new Set(m.groupCloses.filter((close) => close.user_id === who).map((close) => close.date)) : m.closed;
  const fixedTotal = subjectEntries.filter((e) => e.is_fixed).reduce((s, e) => s + e.counted_amount, 0);
  const variableTotal = subjectRank?.total ?? 0;
  const dayOf = (d: string) => subjectEntries.filter((e) => e.date === d);
  const bbangwonDates = [...subjectClosed].filter((d) => isBbangwon(true, dayOf(d))).sort();

  const cells: Record<string, DayCell> = {};
  for (const d of monthGridDates(date)) {
    const es = dayOf(d).filter((e) => !e.is_fixed);
    const closed = subjectClosed.has(d);
    cells[d] = { spend: es.reduce((s, e) => s + e.counted_amount, 0), bbangwon: isBbangwon(closed, dayOf(d)), logged: es.length > 0 || closed };
  }

  const showsUser = (id: string) => feedMode === "all" || (feedMode === "mine" ? id === m.userId : who ? id === who : id !== m.userId);
  const feedEntries = m.entries.filter((e) => showsUser(e.user_id));
  const feedDays = groupByPersonDay(feedEntries);
  const closeKeys = new Set(m.groupCloses.map((close) => `${close.user_id}|${close.date}`));
  const cardKeys = new Set(feedDays.map((day) => `${day.userId}|${day.date}`));
  for (const close of m.groupCloses) {
    if (!showsUser(close.user_id)) continue;
    if (!cardKeys.has(`${close.user_id}|${close.date}`)) feedDays.push({ userId: close.user_id, date: close.date, items: [] });
  }
  feedDays.sort((a, b) => b.date.localeCompare(a.date));
  const feedTitle = feedMode === "all" ? "모두의 지출 피드"
    : feedMode === "friend" && !who ? "친구들 지출 피드"
    : `${byId.get(feedMode === "mine" ? m.userId : who!)?.nickname ?? ""} 지출 피드`;
  const missing = missingDays(date, mine.map((e) => e.date), m.closed, todayKst());
  const pleaIds = pleaTargets(mine); // 날짜별 최대 변동지출 강조 대상
  const showPleaHint = showsUser(m.userId) && mine.some((e) => pleaIds.has(e.id) && !e.plea);
  const silent = mine.some((e) => pleaIds.has(e.id) && !e.plea && isNagEligible(e.name));
  const nag = me
    ? botLine({ date, entries: mine, closed: m.closed, rank: me.rank, n, plead: mustPlead(me.rank, n) && silent, slot: botSlot() })
    : "";
  const q = (extra: Record<string, string>) => `/?${new URLSearchParams({ date, ...extra })}`;
  const feedParams: Record<string, string> = feedMode === "all" ? {} : feedMode === "mine" ? { feed: "mine" } : { feed: "friend", ...(who ? { who } : {}) };
  const back = q(feedParams);
  // Swiping keeps the same feed (and friend) and moves the month.
  const prevMonth = q({ ...feedParams, date: addMonths(date, -1) });
  const nextMonth = q({ ...feedParams, date: addMonths(date, 1) });
  // A missing notifications table (migration not applied yet) only hides the badge.
  const unread = groupNotifications((notificationResult.data ?? []) as NotificationRow[]).filter((x) => x.unread).length;
  const feedRows = feedDays.flatMap((day) => day.items);
  const trashTargets = new Map(feedRows.map((entry, index) => [
    entry.id, recordAfterRemoval(feedRows, index, Boolean(entry.installment)),
  ]));

  return (
    <SwipeMonth prev={prevMonth} next={nextMonth}>
      <FeedMenuDismiss />
      {!notificationResult.error && <AppBadge count={unread} />}
      <header className="flex h-[54px] items-center justify-between">
        <span className="text-[clamp(24px,7vw,29px)] leading-none font-black tracking-[-2.3px] italic">
          BOOMDDA<b className="text-[#527134]">.</b>
        </span>
        <div className="flex items-center gap-1.5">
          <Link href={`/fixed?date=${date}`} className="min-h-11 rounded-[10px] border border-[#deded1] bg-card px-2.5 py-2 text-xs font-extrabold whitespace-nowrap text-[#344834]">
            <span aria-hidden className="mr-0.5 text-[17px] leading-none">≡</span> {who ? "내 고정비" : "고정비"}
          </Link>
          <Link href="/notifications" aria-label={`알림${unread ? `, 안 읽은 알림 ${unread}개` : ""}`}
            className="relative grid size-11 place-items-center rounded-[10px] border border-[#deded1] bg-card text-[17px]">
            <span aria-hidden>🔔</span>
            {unread > 0 && <span aria-hidden className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-red px-1 text-[11px] leading-5 font-bold text-white tabular-nums">{unread}</span>}
          </Link>
        </div>
      </header>

      <div className="flex min-h-11 items-center justify-between gap-3 pb-2">
          <div className="flex min-w-0 items-center">
            <Link href={prevMonth} aria-label="이전 달" className="grid size-11 shrink-0 place-items-center text-[22px] text-[#5c6659]">‹</Link>
            <DateWheel date={date} className="text-left text-[clamp(21px,6vw,27px)] text-[#253329]" />
            <Link href={nextMonth} aria-label="다음 달" className="grid size-11 shrink-0 place-items-center text-[22px] text-[#5c6659]">›</Link>
          </div>
          <details className="relative min-w-0">
              <summary className="flex min-h-11 max-w-[44vw] cursor-pointer list-none items-center gap-1 rounded-full border border-[#deded1] bg-card px-3 text-xs font-bold text-[#5c6659]">
                <span className="truncate">{m.group.name}</span> <Chevron /><span className="sr-only">그룹 바꾸기·만들기</span>
              </summary>
              <div className="absolute top-full right-0 z-20 mt-1 grid min-w-48 overflow-hidden rounded-xl border border-line bg-card shadow-[0_8px_24px_#2c302220]">
                {m.groups.map((g) => (
                  <form key={g.id} action={selectGroup}>
                    <input type="hidden" name="group_id" value={g.id} />
                    <input type="hidden" name="back" value={`/?date=${date}`} />
                    <button aria-current={g.id === m.group.id ? "true" : undefined}
                      className={`flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm ${g.id === m.group.id ? "bg-soft font-bold" : ""}`}>
                      {g.name}{g.id === m.group.id && <span className="text-xs text-green">보는 중</span>}
                    </button>
                  </form>
                ))}
                <Link href="/settings#my-groups" className="flex min-h-11 items-center gap-1.5 border-t border-line px-3 text-sm font-bold text-green-deep">
                  <span aria-hidden>＋</span> 새 그룹 만들기
                </Link>
              </div>
            </details>
      </div>

      <section id="monthly-summary" aria-label={who ? `${subject?.nickname ?? "친구"}의 이달 요약` : "이달 요약"} className="rounded-[19px] bg-hero px-[15px] pt-3.5 pb-3 text-hero-ink">
        {who && subject && (
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-hero-line pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded-full outline-2 outline-offset-2" style={{ outlineColor: subject.profileColor ?? PROFILE_COLORS[0] }}>
                <Avatar url={subject.avatarUrl} seed={who} size={34} />
              </span>
              <div className="min-w-0">
                <small className="block text-[11px] font-bold text-hero-muted">친구 지출 보는 중</small>
                <strong className="block truncate text-base font-black">{subject.nickname}</strong>
              </div>
            </div>
            <Link href={q({ feed: "mine" })} className="shrink-0 rounded-lg border border-hero-line px-2.5 py-2 text-xs font-bold text-hero-rank">내 기록 보기</Link>
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] items-stretch">
          <div className="min-w-0">
            <span className="block text-[13px] font-bold text-hero-muted">{who ? "절약 순위" : "내 순위"}</span>
            <strong className="my-1 block text-[clamp(22px,6.5vw,34px)] leading-[1.1] font-black tracking-[-0.06em] text-hero-rank">
              {subjectRank ? rankLabel(subjectRank) : "-"} <small className="text-xs tracking-normal text-hero-muted">/ {n}명</small>
            </strong>
          </div>
          <div className="@container relative min-w-0 border-l border-hero-line pl-3">
            {!who && <Link href={`/me?date=${date}`} aria-label="내 기록 보기" className="absolute inset-0" />}
            <span className="block text-[13px] font-bold text-hero-muted">월간 경쟁지출 {who ? "" : "↗"}</span>
            <strong className="my-1 block text-[clamp(18px,min(6.5vw,13cqi),34px)] leading-[1.1] font-black tracking-[-0.045em] tabular-nums">
              <span className="inline-block max-w-full [overflow-wrap:anywhere]">{won(variableTotal)}</span>
            </strong>
          </div>
        </div>
        <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] border-t border-hero-line pt-2">
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-hero-muted">월간 생존고정비</dt>
            <dd className="text-[clamp(13px,3.6vw,17px)] font-extrabold tabular-nums [overflow-wrap:anywhere]">{won(fixedTotal)}</dd>
          </div>
          <div className="min-w-0 border-l border-hero-line pl-3">
            <dt className="text-xs font-semibold text-hero-muted">월간 총지출</dt>
            <dd className="text-[clamp(13px,3.6vw,17px)] font-extrabold tabular-nums [overflow-wrap:anywhere]">{won(variableTotal + fixedTotal)}</dd>
          </div>
        </dl>
        <div className="mt-3 border-t border-hero-line pt-3">
          {rankComparison && (
            <dl className="mb-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-hero-muted">선두 비교</dt>
                <dd className="text-[13px] leading-snug font-extrabold tabular-nums [overflow-wrap:anywhere]">{rankComparison}</dd>
              </div>
              <div className="min-w-0 border-l border-hero-line pl-3">
                <dt className="text-xs font-semibold text-hero-muted">바로 앞 순위 비교</dt>
                <dd className="text-[13px] leading-snug font-extrabold tabular-nums [overflow-wrap:anywhere]">{nearComparison}</dd>
              </div>
            </dl>
          )}
          <ol aria-label={`${n}명 절약 순위`} className="mx-auto grid grid-flow-col gap-1 overflow-x-auto py-1"
            style={{ gridAutoColumns: "minmax(44px, 1fr)", maxWidth: n * 70 + Math.max(0, n - 1) * 4 }}>
            {m.board.map((r) => {
              const mem = byId.get(r.userId)!;
              const isMe = r.userId === m.userId;
              const selected = r.userId === (who ?? m.userId);
              return (
                <li key={r.userId} className="@container min-w-0">
                  <Link href={isMe ? q({ feed: "mine" }) : q({ feed: "friend", who: r.userId })} scroll={false}
                    aria-current={selected ? "true" : undefined} aria-label={`${mem.nickname} 지출 보기`}
                    className="flex min-w-0 flex-col items-center gap-1">
                  {/* Everyone gets a ring: own color if chosen, else the same default as the settings picker. */}
                  <span className="rounded-full outline-2 outline-offset-2"
                    style={{ outlineColor: mem.profileColor ?? PROFILE_COLORS[0] }}>
                    <Avatar url={mem.avatarUrl} seed={r.userId} size="clamp(22px, 55cqi, 32px)" />
                  </span>
                  <span className="w-full truncate text-center text-[11px] font-semibold">{mem.nickname}</span>
                  <span className={`max-w-full rounded-full px-[clamp(2px,7cqi,6px)] py-0.5 text-center text-[clamp(9px,18cqi,10px)] leading-tight font-bold ${selected ? "bg-hero-rank text-hero" : "bg-hero-line text-hero-ink"}`}>
                    {r.tied ? "공동 " : ""}{r.rank}위{isMe ? " · 나" : ""}
                  </span>
                  {mem.midJoin && <span className="text-[11px] leading-none text-hero-muted">중간 참가</span>}
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-hero-line pt-2 text-sm font-bold text-hero-ink">
          <Link href="/season" className="flex min-h-10 items-center justify-between gap-1 rounded-[10px] px-2.5">지난달 시즌 결과 <span aria-hidden>›</span></Link>
          <Link href="/season?live=1" className="flex min-h-10 items-center justify-between gap-1 rounded-[10px] bg-hero-rank px-2.5 font-extrabold text-hero">실시간 순위 경쟁 <span aria-hidden>›</span></Link>
        </div>
      </section>

      <BbangwonCard month={Number(date.slice(5, 7))} dates={bbangwonDates} profileColor={subject?.profileColor} friendId={who ?? undefined} friendName={who ? subject?.nickname : undefined} />

      <HomeCalendar date={date} cells={cells} friendId={who ?? undefined} friendName={who ? subject?.nickname : undefined} />

      {!who && <section aria-label="잔소리봇" className="grid gap-2 rounded-xl bg-soft px-2.5 py-1.5">
        <div className="flex min-h-12 items-center gap-2.5">
          <BotFace url={m.group.bot_image_url} />
          <p className="min-w-0">
            <strong className="block text-xs text-muted">잔소리봇</strong>
            <span className="block text-sm">
              {missing.length === 0
                ? nag
                : missing.length === 1
                  ? `${Number(missing[0].slice(8))}일은 기록이 없네요. 진짜 0원 쓰셨어요?`
                  : `기록 없는 날이 ${missing.length}일이네요. 진짜 0원 쓰셨어요? 누른 날은 빵원으로 마감할게요.`}
            </span>
          </p>
        </div>
        {missing.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pb-1.5 pl-[50px]">
            <form action={closeDays} className="contents">
              <input type="hidden" name="back" value={`/?date=${date}`} />
              {missing.length === 1 ? (
                <button name="date" value={missing[0]} className="min-h-10 rounded-[10px] border border-lime-line bg-lime px-3 text-sm font-extrabold">
                  빵원 맞아요
                </button>
              ) : (
                missing.map((d) => (
                  <button key={d} name="date" value={d} aria-label={`${Number(d.slice(8))}일 빵원으로 마감`}
                    className="min-h-10 min-w-12 rounded-[10px] border border-line bg-card px-2.5 text-sm font-bold tabular-nums">
                    {Number(d.slice(8))}일
                  </button>
                ))
              )}
            </form>
            {missing.length > 1 && (
              <form action={closeDays} className="contents">
                <input type="hidden" name="back" value={`/?date=${date}`} />
                {missing.map((d) => <input key={d} type="hidden" name="date" value={d} />)}
                <button className="min-h-10 rounded-[10px] border border-lime-line bg-lime px-3 text-sm font-extrabold">모두 빵원</button>
              </form>
            )}
            <Link href={`/entry?date=${missing[0]}`} className="min-h-10 content-center rounded-[10px] border border-line bg-card px-3 text-sm font-bold">
              지출 입력하기
            </Link>
          </div>
        )}
      </section>}

      <section id="spending-feed" aria-labelledby="feed-title">
        {(searchFocus || reactionTarget) && <ReactionFeedFocus targetId={(searchFocus || reactionTarget)!} />}
        <div className="mt-4 mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
          <h1 id="feed-title" className="min-w-0 text-[clamp(18px,5.5vw,24px)] font-black tracking-[-0.07em]">
            <i className="text-green not-italic"># </i>
            {feedTitle}
          </h1>
          <Link href={`/search?${new URLSearchParams({ date, scope: feedMode === "friend" ? who ? "person" : "friends" : feedMode, ...(who ? { who } : {}) })}`} aria-label="지출 검색" className="grid size-10 shrink-0 place-items-center rounded-lg text-green-deep hover:bg-soft"><SearchIcon className="size-5" /></Link>
          </div>
          <div role="group" aria-label="피드 보기" className="flex shrink-0 gap-0.5">
            {[
              ["all", "전체", q({})],
              ["friend", "친구", q({ feed: "friend" })],
              ["mine", "나", q({ feed: "mine" })],
            ].map(([k, label, href]) => (
              <Link
                key={k}
                href={href} scroll={false}
                aria-current={feedMode === k ? "true" : undefined}
                className={`grid min-h-11 min-w-11 place-items-center rounded-[20px] px-2 text-xs font-extrabold ${feedMode === k ? "bg-chip-on text-[#263b25]" : "text-[#575e52]"}`}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
        {showPleaHint && <p className="mb-2 text-xs text-muted">깜빡이는 지출에 변명을 남기면 깜빡임이 멈춰요.</p>}
        {feedMode === "friend" && friends.length > 0 && (
          <nav aria-label="친구 고르기" className="-mx-1 mb-2 flex gap-3 overflow-x-auto px-1 pt-1 pb-2">
            {friends.map((f) => {
              const picked = who === f.userId;
              return (
                <Link key={f.userId} href={`${q(picked ? { feed: "friend" } : { feed: "friend", who: f.userId })}`}
                  aria-current={picked ? "true" : undefined} scroll={false}
                  className={`flex w-14 shrink-0 flex-col items-center gap-1 ${who && !picked ? "opacity-45" : ""}`}>
                  <span className="rounded-full outline-2 outline-offset-2"
                    style={{ outlineColor: picked ? (f.profileColor ?? PROFILE_COLORS[0]) : "transparent" }}>
                    <Avatar url={f.avatarUrl} seed={f.userId} size="44px" />
                  </span>
                  <span className={`max-w-full truncate text-xs ${picked ? "font-extrabold" : "font-bold text-[#575e52]"}`}>{f.nickname}</span>
                </Link>
              );
            })}
          </nav>
        )}
        {(entryReactionResult.error || emojiResult.error) && <p className="mb-2 text-xs text-muted">지출 반응을 불러오지 못했어요.</p>}
        {feedDays.map((g, position) => {
          const key = `${g.userId}|${g.date}`;
          const bbangwon = isBbangwon(closeKeys.has(key), g.items);
          const isMe = g.userId === m.userId;
          return (
            <FeedCard key={key} items={g.items} date={g.date} member={byId.get(g.userId)} isMe={isMe} pleaIds={pleaIds} bbangwon={bbangwon} back={back} trashTargets={trashTargets}
              profileColor={byId.get(g.userId)?.profileColor}
              praise={bbangwon ? <BbangwonPraise position={position} /> : undefined}
              wrapEntry={!entryReactionResult.error && !emojiResult.error ? (entry, line, controls, note) => (
                <RecordReactionPicker key={m.group.id} name={entry.name} emojis={emojis} groupId={m.group.id}
                  target={{ entryId: entry.id }} reactions={entryReactions.get(entry.id) ?? []} controls={controls} note={note} reorderable={isMe && g.items.length > 1}>
                  {line}
                </RecordReactionPicker>
              ) : undefined}
              wrapHeader={bbangwon && !reactionResult.error && !emojiResult.error ? (header) => (
                <RecordReactionPicker key={m.group.id} name="빵원 카드" emojis={emojis} groupId={m.group.id}
                  target={{ userId: g.userId, date: g.date }} reactions={reactions.get(key) ?? []}>
                  {header}
                </RecordReactionPicker>
              ) : undefined} />
          );
        })}
        {feedDays.length === 0 && (
          <p className="py-3.5 text-muted">
            이 달에는 표시할 지출이 없어요.{n === 1 && " 친구를 초대하면 친구 지출도 여기에 모여요."}
          </p>
        )}
      </section>
    </SwipeMonth>
  );
}

function FeedCard({ items, date, member, isMe, pleaIds, bbangwon, back, trashTargets, profileColor, praise, wrapEntry, wrapHeader }: { items: Entry[]; date: string; member?: { userId: string; nickname: string; avatarUrl: string | null }; isMe: boolean; pleaIds: Set<number>; bbangwon: boolean; back: string; trashTargets: ReadonlyMap<number, number | null>; profileColor?: string; praise?: React.ReactNode; wrapEntry?: (entry: Entry, line: React.ReactNode, controls?: React.ReactNode, note?: React.ReactNode) => React.ReactNode; wrapHeader?: (header: React.ReactNode) => React.ReactNode }) {
  const total = items.reduce((s, e) => s + e.counted_amount, 0);
  const header = (
    <>
      <header className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-t-[14px] px-[13px] py-3 ${
        bbangwon ? "bg-[#e3edcf]" : "bg-[#eef1e6]"
      } ${items.length ? "border-b border-[#dce3d1]" : "rounded-b-[14px]"}`}
        style={profileColor ? { backgroundColor: profileTint(profileColor, 44) } : undefined}>
        {member && <Avatar url={member.avatarUrl} seed={member.userId} />}
        <div className="grid min-w-0 flex-1 basis-16 [overflow-wrap:anywhere]">
          <strong className="text-base font-extrabold text-green-deep">
            {bbangwon ? (
              <span className="rounded-sm px-0.5 [background:linear-gradient(transparent_51%,#cce99b_51%,#cce99b_91%,transparent_91%)] [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">
                {member?.nickname}
              </span>
            ) : member?.nickname}
          </strong>
          <small className="text-xs text-muted">
            {date.slice(5).replace("-", ".")}{items.length ? ` · ${items.length}건` : ""}
          </small>
        </div>
        {bbangwon ? (
          <div className="-my-3 ml-auto shrink-0" role="img" aria-label="빵원 성공 도장">
            <BbangwonStamp size={76} compact slam />
          </div>
        ) : (
          <div className="ml-auto grid max-w-full shrink-0 text-right leading-tight">
            <small className="text-[11px] font-semibold text-[#4f614a]">하루 합계</small>
            <strong className="text-[clamp(18px,5vw,23px)] font-black whitespace-nowrap text-green-deep tabular-nums">{won(total)}</strong>
          </div>
        )}
      </header>
      {praise}
    </>
  );
  return (
    <article id={isMe && bbangwon ? `bbangwon-${date}` : member ? `friend-day-${member.userId}-${date}` : undefined} className={`mb-2 rounded-[15px] border ${
      bbangwon ? "border-[#d6dfc4] bg-[#edf2df]" : "border-[#e8e4da] bg-card"
    }`} style={bbangwon && profileColor ? { backgroundColor: profileTint(profileColor, 24), borderColor: profileTint(profileColor, 55) } : undefined}>
      {wrapHeader ? wrapHeader(header) : header}
      {items.length > 0 && <ReorderableFeedItems key={items.map(item => item.id).join(",")} date={date} ids={items.map(item => item.id)} enabled={isMe && items.length > 1}>
        {items.map((e) => {
          const gone = !!e.canceled_at;
          const highlight = isMe && !e.plea && pleaIds.has(e.id);
          const trashTarget = trashTargets.get(e.id);
          const trashBack = `${back}#${trashTarget == null ? "spending-feed" : `record-${trashTarget}`}`;
          const entryName = (
            <strong className="min-w-0 text-[15px] [overflow-wrap:anywhere]">
                  <span className={gone ? "text-muted line-through" : ""}>{e.name}{e.installment && ` (${e.installment_no}/${e.installment.months})`}</span>
                  {e.installment && <small className="ml-1 rounded-[9px] bg-soft px-1.5 text-[11px] text-[#4a6245]">{installmentTag(e.installment_no!, e.installment.months, e.installment.mode)}</small>}
                  {e.fixed_kind && <small data-fixed-kind={e.fixed_kind} className="fixed-kind-label ml-1 rounded-[9px] border px-1.5 text-[11px] font-extrabold">{e.is_fixed ? "생존고정비" : "선택고정비"}</small>}
                  {e.review_status === "pending" && <small className="ml-1 rounded border border-wait bg-wait/10 px-1 text-[11px] font-bold text-wait">등록 대기</small>}
                  {e.edited_at && <small className="ml-1 text-[11px] font-normal text-muted">(수정됨)</small>}
                  {gone && <small className="ml-1 text-[11px] font-normal text-red">{e.installment ? "(할부 취소)" : "(취소됨)"}</small>}
                  {!gone && !e.installment && e.counted_amount !== e.amount && <small className="ml-1 text-[11px] font-normal text-red">(부분 취소)</small>}
                </strong>
          );
          const amount = (
            <span className={`${isMe ? "ml-auto w-[clamp(80px,24vw,112px)] text-right" : "ml-auto"} shrink-0 font-bold whitespace-nowrap tabular-nums ${e.is_fixed ? "text-muted" : ""}`}>{won(e.installment ? e.amount : e.counted_amount)}</span>
          );
          const note = e.plea ? (
                <span className="my-1 block border-l-2 border-[#c5ceae] py-0.5 pl-2 text-[13px] text-[#55594d]">
                  <b className="mr-1.5 text-[#4b5b3e]">최후의 변명</b>
                  {e.plea}
                </span>
              ) : null;
          const controls = isMe ? (
            <>
              {amount}
              <details name="feed-record-menu" className="relative shrink-0">
                    <summary aria-label={`${e.name} 기록 관리`} className="grid min-h-11 min-w-11 cursor-pointer list-none place-items-center rounded-lg text-lg font-bold text-muted [&::-webkit-details-marker]:hidden">
                      <span aria-hidden>⋮</span>
                    </summary>
                    <div className="absolute right-0 z-10 grid min-w-28 rounded-lg border border-line bg-card p-1 text-sm shadow-md">
                      <Link className="rounded px-3 py-2 font-bold text-green-deep hover:bg-soft" href={`/entry/${e.id}?back=${encodeURIComponent(back)}&mode=plea`}>{e.plea ? "변명 수정" : "변명하기"}</Link>
                      <Link className="rounded px-3 py-2 hover:bg-soft" href={`/entry/${e.id}?back=${encodeURIComponent(back)}&mode=edit`}>기록 수정</Link>
                      {!e.fixed_kind && !gone && e.counted_amount > 0 && e.date <= todayKst() && (
                        <FixedScopeButton id={e.id} name={e.name} date={e.date} amount={won(e.counted_amount)} back={back} />
                      )}
                      <Link className="rounded px-3 py-2 hover:bg-soft" href={`/entry/${e.id}?back=${encodeURIComponent(back)}&mode=cancel`}>결제 취소 관리</Link>
                      <Link className="rounded px-3 py-2 text-red hover:bg-soft" href={`/entry/${e.id}?back=${encodeURIComponent(trashBack)}&mode=trash`}>기록 삭제</Link>
                    </div>
                  </details>
            </>
          ) : undefined;
          const line = isMe ? entryName : (
            <span className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-0.5">{entryName}{amount}</span>
          );
          return (
            <li id={`record-${e.id}`} data-entry-id={e.id} key={e.id} className={`scroll-mt-3 py-1.5 not-last:border-b not-last:border-line ${highlight ? "plea-profile-highlight" : ""}`}
              style={highlight ? { "--plea-color": profileColor ?? PROFILE_COLORS[0] } as React.CSSProperties : undefined}>
              {wrapEntry ? wrapEntry(e, line, controls, note) : <><div className={isMe ? "flex min-w-0 items-center gap-1.5" : undefined}>{line}{controls}</div>{note}</>}
            </li>
          );
        })}
      </ReorderableFeedItems>}
    </article>
  );
}
