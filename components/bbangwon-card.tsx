"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import { profileTint } from "@/lib/profile-colors";

export function BbangwonCard({ month, dates, profileColor, friendId, friendName }: { month: number; dates: string[]; profileColor?: string; friendId?: string; friendName?: string }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="mt-2.5 flex min-h-[53px] w-full items-center justify-between gap-2 rounded-xl border border-[#d6dfc4] bg-[#edf2df] px-2.5 py-1.5 text-left text-[#314a2e] hover:bg-[#e5edcf]"
        style={profileColor ? { backgroundColor: profileTint(profileColor, 44), borderColor: profileTint(profileColor, 55) } : undefined}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-[#dce9bd] text-sm font-black"
            style={profileColor ? { backgroundColor: profileTint(profileColor, 54) } : undefined}>₩</span>
          <span>
            <strong className="block text-[13px]">{friendName ? `${friendName}님의 빵원 일수` : "빵원 일수"}</strong>
            <small className="block text-[11px] text-[#52634a]">지출 없이 마감한 날</small>
          </span>
        </span>
        <span className="flex shrink-0 items-baseline gap-1 whitespace-nowrap font-black tabular-nums">
          <span className="text-[23px] leading-none">{dates.length}</span>
          <span className="text-[13px]">일</span>
          <span aria-hidden className="ml-1 text-lg leading-none">›</span>
        </span>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[640px] overflow-y-auto rounded-t-[23px] bg-card px-[17px] pt-3.5 pb-[max(18px,env(safe-area-inset-bottom))] text-ink"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-base font-bold">{friendName ? `${friendName}님의 ` : ""}{month}월 빵원 일수</h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={() => dialog.current?.close()}
            className="size-11 rounded-xl text-xl hover:bg-soft"
          >×</button>
        </div>
        <p className="mb-2 text-sm text-muted">지출 없이 하루 마감을 확인한 날짜예요.</p>
        {dates.length > 0 ? (
          <ul className="divide-y divide-line">
            {dates.map((date) => (
              <li key={date}>
                <Link
                  href={friendId ? `/?${new URLSearchParams({ date, feed: "friend", who: friendId })}#friend-day-${friendId}-${date}` : `/calendar?date=${date}`}
                  onClick={() => dialog.current?.close()}
                  className="flex min-h-11 items-center justify-between gap-2 py-2 font-semibold"
                >
                  <span>{month}월 {Number(date.slice(8))}일</span>
                  <span className="text-sm text-muted">빵원 <span aria-hidden>›</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="py-3 text-sm text-muted">이달에 빵원으로 기록된 날이 없어요.</p>}
      </dialog>
    </>
  );
}

