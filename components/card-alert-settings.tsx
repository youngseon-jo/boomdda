"use client";

import { useId, useRef } from "react";
import { setPushAutoConfirm } from "@/app/(app)/actions";
import { limeButton } from "@/lib/button-styles";

/** Inbox gear: the only place for card alert settings (app picker on Android, auto-register everywhere). */
export function CardAlertSettings({ nativeHref, autoConfirm }: { nativeHref: string | null; autoConfirm: boolean | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return <>
    <button type="button" aria-label="카드 알림 설정" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
      className="grid size-9 place-items-center rounded-full text-muted">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </button>
    <dialog ref={dialog} aria-labelledby={title}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40">
      <h2 id={title} className="mb-3 text-base font-black">카드 알림 자동 기록</h2>
      <div className="grid gap-3 text-sm">
        {nativeHref ? (
          <a href={nativeHref} className={`${limeButton} flex items-center justify-center text-center`}>알림 앱 선택·연결 확인</a>
        ) : (
          <p className="rounded-lg bg-soft px-3 py-2 font-bold">앱에서 확인해 주세요!</p>
        )}
        {autoConfirm === null ? (
          <p className="text-muted">연결 정보를 불러오지 못했어요.</p>
        ) : (
          <form action={setPushAutoConfirm} className="flex flex-wrap items-center gap-2">
            <label className="flex flex-1 items-center gap-2">
              <input name="enabled" type="checkbox" defaultChecked={autoConfirm} /> 중복 후보 외에는 자동 등록
            </label>
            <button className="min-h-10 rounded-lg border border-line px-2 font-bold">저장</button>
          </form>
        )}
      </div>
      <button type="button" onClick={() => dialog.current?.close()}
        className="mt-4 min-h-11 w-full rounded-[10px] border border-line bg-card font-extrabold">닫기</button>
    </dialog>
  </>;
}
