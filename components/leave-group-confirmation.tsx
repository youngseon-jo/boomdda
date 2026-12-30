"use client";

import { useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { leaveGroup } from "@/app/(app)/actions";

function LeaveButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending}
    className="min-h-11 rounded-lg bg-red px-4 text-sm font-extrabold text-white disabled:opacity-50">
    {pending ? "나가는 중…" : "나가기"}
  </button>;
}

export function LeaveGroupConfirmation({ groupId, name, lastMember, transfersOwnership }: {
  groupId: string; name: string; lastMember: boolean; transfersOwnership: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  return <>
    <button type="button" aria-haspopup="dialog" className="min-h-10 text-sm font-bold text-red"
      onClick={() => dialog.current?.showModal()}>이 그룹 나가기</button>
    <dialog ref={dialog} aria-labelledby={title} aria-describedby={description}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40">
      <h2 id={title} className="mb-2 text-base font-black">이 그룹에서 나갈까요?</h2>
      <p id={description} className="text-sm [overflow-wrap:anywhere]">
        <strong>‘{name}’</strong>에 더 이상 참여하지 않아요.
        {lastMember && <strong className="mt-1 block text-red">마지막 멤버라 나가면 그룹이 삭제돼요.</strong>}
        {transfersOwnership && <span className="mt-1 block">그룹을 만든 사람의 권한은 다음 멤버에게 넘어가요.</span>}
      </p>
      <form action={leaveGroup} className="mt-4 flex flex-wrap justify-end gap-2">
        <input type="hidden" name="group_id" value={groupId} />
        <input type="hidden" name="back" value="/settings?done=leave" />
        <button type="button" onClick={() => dialog.current?.close()}
          className="min-h-11 rounded-lg border border-line px-4 text-sm font-bold">취소</button>
        <LeaveButton />
      </form>
    </dialog>
  </>;
}
