"use client";
import { type FixedRule, type FixedKind } from "@/lib/fixed-kind";

import { useState, useTransition } from "react";
import { TrashIcon } from "@/components/trash-icon";
import { processInboxSelection } from "../actions";
import { ActionResult } from "@/components/action-result";
import { EntryNameFields } from "../entry/entry-name-fields";
import { Chevron } from "@/components/chevron";
import { won } from "@/lib/ledger";

type InboxItem = { id: number; date: string; name: string; amount: number; fixed_kind: FixedKind | null; plea: string | null; duplicate: boolean };

export function InboxReview({ items, aliases, fixedNames }: {
  items: InboxItem[];
  aliases: { raw_merchant: string; name: string }[];
  fixedNames: FixedRule[];
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const validSelected = items.filter((item) => selected.has(item.id));
  const ordinary = items.filter((item) => !item.duplicate);
  const allOrdinary = ordinary.length > 0 && ordinary.every((item) => selected.has(item.id));

  function run(form: FormData) {
      setMessage("");
      startTransition(async () => {
        try {
          const result = await processInboxSelection(form);
          const completed = new Set(result.completed);
          setSelected((previous) => new Set([...previous].filter((id) => !completed.has(id))));
          setMessage(result.message);
        } catch {
          setMessage("처리 결과를 확인하지 못했어요. 다시 시도해 주세요.");
        }
      });
  }

  return (
    <form className="mt-3" onSubmit={(event) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (!(submitter instanceof HTMLButtonElement) || !validSelected.length) return;
      run(new FormData(event.currentTarget, submitter));
    }}>
      <fieldset disabled={pending} className="grid gap-2">
        {items.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            {ordinary.length > 0 ? (
              <label className="flex min-h-11 min-w-0 items-center gap-2 text-sm font-bold">
                <input type="checkbox" checked={allOrdinary} onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((previous) => {
                    const next = new Set(previous);
                    for (const { id } of ordinary) {
                      if (checked) next.add(id);
                      else next.delete(id);
                    }
                    return next;
                  });
                }} />
                전체 선택{ordinary.length !== items.length && " (중복 후보 제외)"}
              </label>
            ) : <span />}
            <button name="operation" value="trash" disabled={!validSelected.length}
              className="min-h-11 shrink-0 rounded-[10px] bg-red px-3 text-sm font-bold whitespace-nowrap text-white enabled:hover:bg-red/90 disabled:bg-soft disabled:text-muted">
              선택한 항목 지우기
            </button>
          </div>
        )}
        {items.map((item) => {
          const open = expanded.has(item.id);
          return (
            <fieldset key={item.id} className="grid min-w-0 gap-2 rounded-[10px] border border-line bg-card p-2.5">
              <legend className="sr-only">{item.name}</legend>
              <div className="flex items-center gap-2">
                {/* 44px 누름 영역, 음수 여백으로 자리는 체크박스 크기 그대로 */}
                <label className="-m-3 grid size-11 shrink-0 place-items-center">
                <input type="checkbox" name="selected" value={item.id} checked={selected.has(item.id)}
                  aria-label={`${item.name} 등록 선택`} className="size-5"
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelected((previous) => {
                      const next = new Set(previous);
                      if (checked) next.add(item.id);
                      else next.delete(item.id);
                      return next;
                    });
                  }} />
                </label>
                <button type="button" aria-expanded={open} onClick={() => setExpanded((previous) => {
                  const next = new Set(previous);
                  if (open) next.delete(item.id);
                  else next.add(item.id);
                  return next;
                })} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left">
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">
                    {item.duplicate && <span className="mr-1 text-red">중복?</span>}{item.name}
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums">{won(item.amount)}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{item.date.slice(5).replace("-", ".")}</span>
                  <Chevron up={open} className="shrink-0 text-muted" />
                </button>
                <button type="button" aria-label={`${item.name} 휴지통으로 이동`} title="휴지통으로 이동"
                  className="grid size-10 shrink-0 place-items-center rounded-lg bg-red/10 text-red hover:bg-red/20"
                  onClick={() => {
                    const form = new FormData();
                    form.set("operation", "trash");
                    form.set("selected", String(item.id));
                    run(form);
                  }}><TrashIcon /></button>
              </div>
              {/* hidden, not unmounted: collapsed fields still submit with the form */}
              <div hidden={!open} className="grid gap-2">
                {item.duplicate && <p className="text-sm font-bold text-red">중복 후보 · 같은 결제인지 확인해 주세요.</p>}
                <EntryNameFields aliases={aliases} fixedNames={fixedNames}
                  fields={{ name: `name-${item.id}`, amount: `amount-${item.id}`, date: `date-${item.id}`, fixed: `fixed-${item.id}`, plea: `plea-${item.id}` }}
                  initialName={item.name} initialAmount={item.amount} initialDate={item.date}
                  initialFixed={item.fixed_kind} initialPlea={item.plea ?? ""} />
              </div>
            </fieldset>
          );
        })}
        {items.length > 0 && (
          <button name="operation" value="confirm" disabled={!validSelected.length}
            className="min-h-11 rounded-[10px] border border-lime-line bg-lime px-2 font-extrabold disabled:border-line disabled:bg-soft disabled:text-muted">
            {pending ? "처리 중…" : `선택한 항목 ${validSelected.length}건 등록`}
          </button>
        )}
      </fieldset>
      <div className={message ? "mt-3" : undefined}><ActionResult message={message} /></div>
    </form>
  );
}
