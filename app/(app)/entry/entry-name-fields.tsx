"use client";
import { type FixedRule, type FixedKind, ruleKind } from "@/lib/fixed-kind";

import { useState } from "react";
import { fixedCostWord } from "@/lib/ledger";
import { AmountInput } from "./amount-input";

export const ENTRY_FIELD = "w-full min-w-0 rounded-[9px] border border-line bg-card p-2";

export function EntryNameFields({
  fixedNames,
  aliases,
  fields,
  initialName = "",
  initialAmount,
  initialAmountText,
  initialDate,
  initialFixed,
  initialPlea = "",
  required = false,
}: {
  fixedNames: FixedRule[];
  aliases: { raw_merchant: string; name: string }[];
  fields?: { name: string; amount: string; date: string; fixed: string; plea: string };
  initialName?: string;
  initialAmount?: number | null;
  initialAmountText?: string;
  initialDate: string;
  initialFixed?: FixedKind | null;
  initialPlea?: string;
  required?: boolean;
}) {
  const [name, setName] = useState(initialName);
  const [override, setOverride] = useState<FixedKind | "" | undefined>(initialFixed === null ? "" : initialFixed);
  const trimmed = name.trim();
  const suggested = aliases.find((alias) => alias.raw_merchant === trimmed)?.name;
  const fixed = override ?? ruleKind(fixedNames, trimmed) ?? "";
  const fixedHint = fixed ? null : fixedCostWord(trimmed);

  function changeName(value: string) {
    if (value.trim() !== trimmed) setOverride(undefined);
    setName(value);
  }

  return (
    <>
      <label className="grid gap-1 font-bold">
        항목 이름
        <input name={fields?.name ?? "name"} value={name} onChange={(event) => changeName(event.target.value)}
          required={required} maxLength={50} placeholder="예: 편의점" className={ENTRY_FIELD} />
      </label>
      {suggested && suggested !== trimmed && (
        <button type="button" onClick={() => changeName(suggested)}
          className="min-h-11 rounded-[9px] border border-line bg-card px-2 text-left text-sm font-bold">
          기억한 이름 쓰기 · {suggested}
        </button>
      )}
      <label className="grid gap-1 font-bold">
        금액 (원)
        <AmountInput name={fields?.amount} initialAmount={initialAmount} initialText={initialAmountText}
          required={required} allowNegative={!required} className={ENTRY_FIELD} />
      </label>
      <label className="grid gap-1 font-bold">
        날짜
        <input name={fields?.date ?? "date"} type="date" required={required} defaultValue={initialDate} className={ENTRY_FIELD} />
      </label>
      {fixedHint && (
        <button type="button" onClick={() => setOverride("survival")}
          className="min-h-11 rounded-[9px] border border-lime-line bg-[#f3f7e6] px-2 text-left text-sm font-bold">
          💡 &lsquo;{fixedHint}&rsquo;은(는) 생존고정비 같아요 · 생존고정비로 체크
        </button>
      )}
      <label className="grid gap-1 font-bold">
        지출 분류
        <select name={fields?.fixed ?? "is_fixed"} value={fixed} onChange={event => setOverride(event.target.value as FixedKind | "")} className={ENTRY_FIELD}>
          <option value="">일반 지출 · 순위 포함</option>
          <option value="survival">생존고정비 · 순위 제외</option>
          <option value="choice">선택고정비 · 순위 포함</option>
        </select>
      </label>
      <label className="grid gap-1 font-bold">
        최후의 변명
        <input name={fields?.plea ?? "plea"} defaultValue={initialPlea} maxLength={160}
          placeholder="할 말이 있다면 지금 하세요. (선택)" className={ENTRY_FIELD} />
      </label>
    </>
  );
}
