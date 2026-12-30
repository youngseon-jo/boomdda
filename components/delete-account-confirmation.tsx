"use client";

import { useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { deleteMyAccount } from "@/app/(app)/actions";

function DeleteButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending}
    className="min-h-11 rounded-lg bg-red px-4 text-sm font-extrabold text-white disabled:opacity-50">
    {pending ? "탈퇴하는 중…" : "탈퇴하기"}
  </button>;
}

/** 탈퇴 버튼 → "정말 탈퇴하시겠습니까?" 확인창 → 한 번 더 눌러야 탈퇴. */
export function DeleteAccountConfirmation() {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
      className="min-h-11 w-full rounded-[10px] border border-red bg-red font-extrabold text-white">탈퇴하기</button>
    <dialog ref={dialog} aria-labelledby={title} aria-describedby={description}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40">
      <h2 id={title} className="mb-2 text-base font-black">정말 탈퇴하시겠습니까?</h2>
      <p id={description} className="text-sm">
        <strong className="text-red">내 가계부와 기록이 모두 지워지고 되돌릴 수 없어요.</strong>
      </p>
      <form action={deleteMyAccount} className="mt-4 flex flex-wrap justify-end gap-2">
        <input type="hidden" name="confirm" value="yes" />
        <button type="button" onClick={() => dialog.current?.close()}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-bold">취소</button>
        <DeleteButton />
      </form>
    </dialog>
  </>;
}
