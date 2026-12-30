"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { SearchIcon } from "@/components/search-icon";
import type { SearchPeriod, SearchScope, searchOptions } from "@/lib/feed-search";

type Person = { user_id: string; nickname: string; avatar_url: string | null; profile_color: string | null };
type Options = ReturnType<typeof searchOptions>;
type State = Pick<Options, "q" | "scope" | "period" | "who" | "from" | "to">;
const scopeLabels: [SearchScope, string][] = [["all", "전체"], ["mine", "나"], ["friends", "친구 전체"], ["person", "친구 지정"]];
const periodLabels: [SearchPeriod, string][] = [["all", "전체 기간"], ["month", "이번 달"], ["quarter", "최근 3개월"], ["year", "올해"], ["custom", "직접 지정"]];

export function FeedSearchForm({ options, friends }: { options: Options; friends: Person[] }) {
  const router = useRouter();
  const [state, setState] = useState<State>(options);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function submit(next: State, requireFriend = true) {
    if (requireFriend && next.scope === "person" && !friends.some(friend => friend.user_id === next.who)) {
      setError("검색할 친구를 골라 주세요.");
      return;
    }
    if (next.period === "custom" && (!next.from || !next.to || next.from > next.to)) {
      setError("시작일과 종료일을 확인해 주세요.");
      return;
    }
    setError("");
    const params = new URLSearchParams({ date: options.date, q: next.q.trim(), scope: next.scope, period: next.period });
    if (next.scope === "person") params.set("who", next.who);
    if (next.period === "custom") {
      params.set("from", next.from);
      params.set("to", next.to);
    }
    startTransition(() => router.push(`/search?${params}`, { scroll: false }));
  }
  function change(patch: Partial<State>, immediate = true) {
    const next = { ...state, ...patch };
    setState(next);
    setError("");
    if (immediate && next.q.trim()) submit(next, false);
  }

  return <form aria-busy={pending} className="grid gap-3" onSubmit={event => { event.preventDefault(); submit(state); }}>
    <div className="flex min-w-0 gap-2">
      <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-lime-line bg-card px-3">
        <SearchIcon className="size-5 shrink-0 text-muted" />
        <input aria-label="검색어" type="search" enterKeyHint="search" maxLength={100} value={state.q} onChange={event => change({ q: event.target.value }, false)} placeholder="항목 이름, 최후의 변명" className="min-h-12 w-full min-w-0 bg-transparent text-[15px] outline-none" />
      </label>
      <button className="min-h-12 shrink-0 rounded-xl border border-lime-line bg-lime px-4 text-sm font-extrabold">{pending ? "검색 중…" : "검색"}</button>
    </div>
    <fieldset className="grid grid-cols-4 gap-1 rounded-xl bg-soft p-1">
      <legend className="sr-only">검색할 피드</legend>
      {scopeLabels.map(([scope, title]) => <button key={scope} type="button" aria-pressed={state.scope === scope} onClick={() => change({ scope, who: scope === "person" ? state.who : "" })} className={`min-h-11 rounded-lg px-1 text-xs font-extrabold ${state.scope === scope ? "bg-lime text-ink shadow-sm" : "text-muted"}`}>{title}</button>)}
    </fieldset>
    {state.scope === "person" && <div className="flex min-w-0 gap-3 overflow-x-auto px-1 py-1" aria-label="검색할 친구 선택">
      {friends.map(friend => <button key={friend.user_id} type="button" aria-pressed={state.who === friend.user_id} onClick={() => change({ who: friend.user_id })} className={`flex w-14 shrink-0 flex-col items-center gap-1 text-xs font-bold ${state.who && state.who !== friend.user_id ? "opacity-50" : ""}`}>
        <span className="rounded-full outline-2 outline-offset-2" style={{ outlineColor: state.who === friend.user_id ? friend.profile_color ?? "#9eaf68" : "transparent" }}><Avatar url={friend.avatar_url} seed={friend.user_id} size={42} /></span><span className="max-w-full truncate">{friend.nickname}</span>
      </button>)}
      {!friends.length && <p className="text-sm text-muted">그룹에 함께 검색할 친구가 없어요.</p>}
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-soft p-2.5">
      <label className="flex items-center gap-2 text-sm font-bold">기간
        <select aria-label="검색 기간" value={state.period} onChange={event => change({ period: event.target.value as SearchPeriod })} className="min-h-10 rounded-lg border border-line bg-card px-2">
          {periodLabels.map(([period, label]) => <option key={period} value={period}>{label}</option>)}
        </select>
      </label>
      <span className="text-xs font-bold text-muted">항목 이름 · 최후의 변명</span>
      {state.period === "custom" && <div className="grid w-full grid-cols-2 gap-2">
        <label className="grid min-w-0 gap-1 text-xs font-bold">시작일<input type="date" aria-label="시작일" value={state.from} onChange={event => change({ from: event.target.value }, false)} className="min-h-10 min-w-0 rounded-lg border border-line bg-card p-2" /></label>
        <label className="grid min-w-0 gap-1 text-xs font-bold">종료일<input type="date" aria-label="종료일" value={state.to} onChange={event => change({ to: event.target.value }, false)} className="min-h-10 min-w-0 rounded-lg border border-line bg-card p-2" /></label>
      </div>}
    </div>
    {pending && <p role="status" className="text-xs text-muted">검색 결과를 불러오는 중이에요.</p>}
    {error && <p role="alert" className="text-sm font-bold text-red">{error}</p>}
  </form>;
}
