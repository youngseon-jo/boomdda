"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import type { FixedKind } from "@/lib/fixed-kind";
import { FIXED_SCOPES, type FixedScope } from "@/lib/fixed-scope";
import { useFormStatus } from "react-dom";
import { classifyEntryAsFixed } from "@/app/(app)/actions";

/** 같은 이름 기록 중 어디까지 함께 바꿀지 고르는 라디오. 서버 액션은 "scope" 값을 읽는다. */
export function FixedScopeChoices({ date, fixed = true, scopes = FIXED_SCOPES, defaultScope = "entry" }: {
  date: string; fixed?: boolean; scopes?: readonly FixedScope[]; defaultScope?: FixedScope;
}) {
  const [year, month, day] = date.split("-").map(Number);
  const verb = fixed ? "적용해요" : "고정비에서 빼요";
  const choices = [
    { id: "entry" as const, title: "이 기록만", detail: `선택한 기록만 ${verb}. 할부는 모든 회차에 ${verb}.` },
    { id: "month" as const, title: "이 달만", detail: `${year}년 ${month}월의 같은 이름 기록에 ${verb}.` },
    { id: "after" as const, title: "선택한 날짜부터", detail: `${year}년 ${month}월 ${day}일부터 같은 이름의 기존 기록과 앞으로 들어올 기록에 ${verb}.` },
    { id: "all" as const, title: "모든 달", detail: `지난 기록, 이후 기록, 앞으로 들어올 기록까지 같은 이름 전체에 ${verb}.` },
  ];
  return (
    <fieldset className="grid gap-1.5 rounded-lg border border-line p-2.5">
      <legend className="px-1 text-sm font-bold">{fixed ? "고정비 적용 범위" : "고정비 해제 범위"}</legend>
      {choices.filter(({ id }) => scopes.includes(id)).map(({ id, title, detail }) => (
        <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-soft px-2 py-1.5">
          <input type="radio" name="scope" value={id} defaultChecked={id === defaultScope} className="size-4 shrink-0" />
          <span><strong className="block text-sm">{title}</strong><small className="block text-muted">{detail}</small></span>
        </label>
      ))}
      <p className="px-1 text-xs text-muted">바뀐 기록마다 친구들에게 (수정됨)이 보여요. 지난 시즌 순위가 바뀌면 그룹원에게 알림이 가요.</p>
    </fieldset>
  );
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className="min-h-11 rounded-[10px] border border-lime-line bg-lime font-extrabold disabled:opacity-50">
      {pending ? "등록 중…" : label}
    </button>
  );
}

/** 고정비 등록 폼: 내용(children) + 범위 + 등록 버튼. 입력한 날짜가 바뀌면 범위 설명도 따라간다. */
export function FixedScopeForm({ date, children, action, saveLabel }: {
  date: string; children: ReactNode; action: (data: FormData) => Promise<void>; saveLabel: string;
}) {
  const [enteredDate, setEnteredDate] = useState("");
  return (
    <form action={action} className="grid gap-2" onChange={(event) => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.name === "date") setEnteredDate(input.value);
    }}>
      {children}
      <FixedKindSelect required />
      <FixedScopeChoices date={enteredDate || date} />
      <SubmitButton label={saveLabel} />
    </form>
  );
}

/** 기록 수정 화면의 고정비 체크: 체크를 바꾸면 범위를 고르게 한다. */
export function FixedKindSelect({ initial = null, required = false, onChange }: {
  initial?: FixedKind | null; required?: boolean; onChange?: (kind: FixedKind | null) => void;
}) {
  return <label className="grid gap-1 text-sm font-bold">
    고정비 분류
    <select name="is_fixed" defaultValue={initial ?? ""} required={required} onChange={event => onChange?.(event.target.value as FixedKind || null)} className="min-h-11 rounded-lg border border-line bg-card px-2">
      {!required && <option value="">일반 지출 · 순위 포함</option>}
      {required && <option value="" disabled>분류를 선택해 주세요</option>}
      <option value="survival">생존고정비 · 순위 제외</option>
      <option value="choice">선택고정비 · 순위 포함</option>
    </select>
  </label>;
}

export function FixedCheckbox({ initial, date, locked = false }: { initial: FixedKind | null; date: string; locked?: boolean }) {
  const [kind, setKind] = useState(initial);
  if (locked) return <><input type="hidden" name="is_fixed" value={initial ?? ""} /><p className="text-xs text-muted">지난 시즌의 고정비 분류는 보존돼요.</p></>;
  return <>
    <input type="hidden" name="was_fixed" value={initial ?? ""} />
    <FixedKindSelect initial={initial} onChange={setKind} />
    {kind !== initial && <FixedScopeChoices date={date} fixed={kind !== null} />}
  </>;
}

/** 홈 피드 '⋯ → 고정비로 보내기': 범위를 골라 바로 등록한다. */
export function FixedScopeButton({ id, name, date, amount, back }: { id: number; name: string; date: string; amount: string; back: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useId();
  const [session, setSession] = useState(0);

  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog"
        className="rounded px-3 py-2 text-left whitespace-nowrap hover:bg-soft"
        onClick={() => dialog.current?.showModal()}>
        고정비로 보내기
      </button>
      <dialog ref={dialog} aria-labelledby={title}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40"
        onClose={() => {
          setSession((current) => current + 1);
          const menu = trigger.current?.closest("details");
          if (menu) {
            menu.open = false;
            menu.querySelector("summary")?.focus({ preventScroll: true });
          }
        }}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id={title} className="text-base font-black">고정비로 보내기</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 px-2 text-sm font-bold">닫기</button>
        </div>
        <FixedScopeForm key={session} date={date} action={classifyEntryAsFixed} saveLabel="고정비로 등록">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={back} />
          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-soft px-2.5 py-2">
            <span className="min-w-0 font-bold [overflow-wrap:anywhere]">{name}<small className="block font-normal text-muted">{date}</small></span>
            <strong className="shrink-0 tabular-nums">{amount}</strong>
          </div>
        </FixedScopeForm>
      </dialog>
    </>
  );
}
