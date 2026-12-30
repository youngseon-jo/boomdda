"use client";

import { useEffect, useState } from "react";
import { limeButton } from "@/lib/button-styles";
import { WEEKDAYS, addMonths, weekdayIndex, won } from "@/lib/ledger";
import { encodeNuga, nugaName, pickDays, type NugaRequest } from "@/lib/nuga-link";
import { nugaCandidates } from "./actions";

type Loaded = Awaited<ReturnType<typeof nugaCandidates>>;
const first = (date: string) => date.slice(0, 7) + "-01";
const arrow = "grid h-11 place-items-center text-[25px] disabled:opacity-30";

/** 정산할 지출 고르기. 모임 날짜가 있는 달부터 열고, 달을 넘겨도 고른 것은 남는다. */
export function NugaPick({ request, today }: { request: Extract<NugaRequest, { type: "import" }>; today: string }) {
  const [month, setMonth] = useState(first(request.date && request.date < today ? request.date : today));
  const [loaded, setLoaded] = useState<Record<string, Loaded | "error" | undefined>>({});
  const [picked, setPicked] = useState<Loaded["rows"]>([]);
  const [names, setNames] = useState<Record<number, string>>({}); // 바꿔 적은 이름. 붐따 기록은 반영할 때 바뀐다.
  const data = loaded[month];

  useEffect(() => {
    if (data) return;
    let stale = false;
    const put = (value: Loaded | "error") => { if (!stale) setLoaded((all) => ({ ...all, [month]: value })); };
    nugaCandidates(month).then(put, () => put("error"));
    return () => { stale = true; };
  }, [month, data]);

  const rows = data && data !== "error" ? data.rows : [];
  const taken = data && data !== "error" ? data.taken : 0;
  const sum = picked.reduce((s, e) => s + e.amount, 0);
  const give = () => {
    const entries = picked.map((e) => {
      const rename = nugaName(names[e.id] ?? "");
      return rename && rename !== nugaName(e.name) ? { ...e, rename } : e;
    });
    window.location.href = `${request.back}#boomdda=${encodeNuga({ state: request.state, entries })}`;
  };

  return (
    <div className="grid gap-3">
      <h1 className="text-xl font-black">붐따에서 가져올 지출</h1>
      <p>정산할 지출을 고르세요. 이름과 금액이 누가먹었어로 넘어가고, 함께 쓰는 모임이라면 친구에게도 보여요. 카드 이름만 떠 있으면 고른 뒤 알아볼 수 있게 바꿔 주세요.</p>
      <div className="grid grid-cols-[44px_1fr_44px] items-center rounded-[14px] bg-hero px-1 text-center text-hero-ink">
        <button type="button" aria-label="이전 달" className={arrow} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <strong aria-live="polite" className="text-[19px]">{Number(month.slice(0, 4))}년 {Number(month.slice(5, 7))}월</strong>
        <button type="button" aria-label="다음 달" className={arrow} disabled={month >= first(today)} onClick={() => setMonth(addMonths(month, 1))}>›</button>
      </div>
      {!data && <p className="text-muted">불러오는 중이에요.</p>}
      {data === "error" && (
        <p role="alert" className="font-bold">
          기록을 불러오지 못했어요.{" "}
          <button type="button" className="min-h-11 underline" onClick={() => setLoaded((all) => ({ ...all, [month]: undefined }))}>다시 불러오기</button>
        </p>
      )}
      {taken > 0 && <p className="text-muted">이달에 이미 반영한 지출 {taken}건은 빼고 보여 드려요.</p>}
      {data && data !== "error" && !rows.length && <p className="text-muted">이달에는 가져올 수 있는 지출이 없어요.</p>}
      {pickDays(rows.map((e) => e.date), request.date).map((d) => (
        <section key={d} className="grid gap-1.5">
          <h2 className="font-bold">
            {Number(d.slice(5, 7))}월 {Number(d.slice(8))}일 <small className="font-medium text-muted">{WEEKDAYS[weekdayIndex(d)]}요일{d === request.date && ", 모임 날"}</small>
          </h2>
          <ul className="grid gap-1.5">
            {rows.filter((e) => e.date === d).map((e) => (
              <li key={e.id}>
                <label className="flex min-h-11 items-center gap-2 rounded-[10px] border border-line bg-card px-3">
                  <input type="checkbox" checked={picked.some((p) => p.id === e.id)} onChange={(ev) => setPicked(ev.target.checked ? [...picked, e] : picked.filter((p) => p.id !== e.id))} />
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  <b>{won(e.amount)}</b>
                </label>
                {picked.some((p) => p.id === e.id) && (
                  <label className="mt-1.5 flex items-center gap-2 pl-3 text-sm font-bold text-muted">이름
                    <input value={names[e.id] ?? nugaName(e.name)} maxLength={20} autoComplete="off" aria-label={`${e.name} 이름`}
                      onChange={(ev) => setNames({ ...names, [e.id]: ev.target.value })}
                      className="min-h-11 min-w-0 flex-1 rounded-[10px] border border-line bg-card px-3 text-base text-ink" />
                  </label>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <a className="py-2 text-center font-bold" href={request.back}>취소하고 돌아가기</a>
      {/* 하단 메뉴 바로 위에 붙인다. */}
      <div className="sticky bottom-[calc(67px+env(safe-area-inset-bottom))] bg-paper py-2">
        <button type="button" className={`${limeButton} min-h-11 w-full`} disabled={!picked.length} onClick={give}>
          {picked.length ? `${picked.length}건 · ${won(sum)} 가져가기` : "지출을 골라 주세요"}
        </button>
      </div>
    </div>
  );
}
