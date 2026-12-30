"use client";

import { fixedKindLabel, type FixedRule } from "@/lib/fixed-kind";
import { FixedKindSelect } from "./fixed-scope-preview";
import { useRef, useState, useTransition } from "react";
import { addFixedName, removeFixedName } from "@/app/(app)/actions";

export function FixedCostSettings({ names }: { names: FixedRule[] }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const addButton = useRef<HTMLButtonElement>(null);

  function close() {
    setAdding(false);
    setError("");
    addButton.current?.focus();
  }

  return (
    <section className="p-3" aria-label="자동 고정비 이름">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h2 className="font-extrabold">자동 고정비 이름</h2>
        <span className="text-[11px] text-muted">이 이름으로 기록하면 자동으로 고정비가 돼요</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {names.map(({ name, fixed_kind }) => (
          <form key={name} action={removeFixedName} data-fixed-kind={fixed_kind}
            className="fixed-kind-label inline-flex max-w-full items-center gap-1 rounded-full border pl-2.5 text-xs font-semibold">
            <span className="min-w-0 [overflow-wrap:anywhere]">{name} · {fixedKindLabel(fixed_kind)}</span>
            <input type="hidden" name="name" value={name} />
            <button aria-label={`${name} 고정비에서 빼기`} className="grid size-8 shrink-0 place-items-center text-red">×</button>
          </form>
        ))}
        <button ref={addButton} type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}
          className="min-h-8 rounded-full border border-dashed border-[#8493a7] bg-white px-2.5 text-xs font-semibold">＋ 추가</button>
      </div>
      {!names.length && <p className="mt-1 text-xs text-muted">고정비로 등록한 이름이 여기에 자동으로 모여요.</p>}
      {adding && <form onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (names.some(rule => rule.name === String(data.get("name") ?? "").trim())) {
          setError("이미 등록된 고정비 항목이에요.");
          return;
        }
        start(async () => {
          try {
            await addFixedName(data);
            close();
          } catch {
            setError("고정비를 추가하지 못했어요. 다시 시도해 주세요.");
          }
        });
      }} className="mt-2 flex flex-wrap gap-1.5">
        <input name="name" aria-label="고정비 항목 추가" placeholder="항목 이름" maxLength={50} required
          className="min-h-10 min-w-0 flex-1 basis-24 rounded-lg border border-line bg-[#f6f8fb] px-2 text-sm" />
        <FixedKindSelect required />
        <button disabled={pending} className="min-h-10 rounded-lg border border-line bg-card px-2 text-sm font-bold">저장</button>
        <FixedKindSelect required />
        <button disabled={pending} type="button" onClick={close} className="min-h-10 rounded-lg border border-line bg-card px-2 text-sm font-semibold">취소</button>
      </form>}
      {error && adding && <p role="alert" className="mt-1 text-xs text-red">{error}</p>}
    </section>
  );
}
