"use client";
import { type FixedRule, parseFixedKind } from "@/lib/fixed-kind";

import { useState, useTransition } from "react";
import { photoDuplicateKey, type PhotoRow } from "@/lib/photo-ledger";
import { savePhotoEntries } from "../actions";
import { EntryNameFields } from "./entry-name-fields";
import { ActionResult } from "@/components/action-result";
import { TrashIcon } from "@/components/trash-icon";

type SelectedFile = { file: File; rows?: PhotoRow[]; error?: string; duplicateCheckUnavailable?: boolean };
const reviewLabels = { incoming: "입금 · 정산받은 돈", transfer: "이체 · 지출인지 확인", unknown: "거래 종류 확인 필요" };

export function PhotoReview({ aliases, fixedNames, date }: {
  date: string;
  aliases: { raw_merchant: string; name: string }[];
  fixedNames: FixedRule[];
}) {
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [message, setMessage] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [pending, startTransition] = useTransition();
  const hasUnfinished = files.some((item) => !item.rows);
  const seen = new Map<string, number>();
  const unique = new Map<string, PhotoRow>();
  files.forEach((file, index) => {
    for (const row of file.rows ?? []) {
      if (unique.has(row.sourceRef)) continue;
      const key = photoDuplicateKey(row.date, row.amount, row.raw);
      const otherImage = !!key && seen.has(key) && seen.get(key) !== index;
      if (key && !seen.has(key)) seen.set(key, index);
      unique.set(row.sourceRef, { ...row, duplicate: row.duplicate || otherImage });
    }
  });
  const rows = [...unique.values()].filter((row) => !dismissed.has(row.sourceRef))
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  const nameFor = (row: PhotoRow) => aliases.find((alias) => alias.raw_merchant === row.raw)?.name ?? row.raw.slice(0, 50);
  const isSelected = (row: PhotoRow) => selection[row.sourceRef] ??
    (!row.canceled && !row.needsReview && !row.duplicate && (row.amount ?? 0) > 0 && !!row.date && !!nameFor(row));
  const selectedCount = rows.filter(isSelected).length;
  const field = "w-full min-w-0 rounded-[9px] border border-line bg-card p-2";

  function readPhotos() {
    setMessage("");
    startTransition(async () => {
      for (const [index, item] of files.entries()) {
        if (item.rows) continue;
        let result: SelectedFile;
        try {
          const response = await fetch(`/api/photo-read?date=${encodeURIComponent(date)}`, { method: "POST", body: item.file });
          const body = await response.json();
          result = response.ok
            ? { file: item.file, rows: body.rows, duplicateCheckUnavailable: body.duplicateCheckUnavailable }
            : { file: item.file, error: body.message };
        } catch {
          result = { file: item.file, error: "연결이 끊겼어요. 다시 시도해 주세요." };
        }
        setFiles((current) => current.map((value, i) => i === index ? result : value));
        if (result.error) break;
      }
    });
  }

  return (
    <section className="grid gap-3">
      <label className="grid gap-1 font-bold">
        카드 이용내역 사진
        <input type="file" multiple accept="image/png,image/jpeg" className={field} disabled={pending}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (!selected.length) return;
            if (selected.length > 5 || selected.some((file) => file.size > 3 * 1024 * 1024)) {
              setMessage("한 장당 3MB 이하로, 최대 5장까지 선택해 주세요.");
              return;
            }
            setFiles(selected.map((file) => ({ file })));
            setDismissed(new Set());
            setSelection({});
            setMessage("");
          }} />
      </label>
      <p className="text-sm text-muted">내역 읽기를 누르면 선택한 사진이 판독을 위해 Anthropic으로 전송돼요.</p>
      {files.map((item, index) => (
        <div key={index} className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
          <span className="min-w-0 break-all">{item.file.name}</span>
          <span role={item.error ? "alert" : undefined}>{item.error ?? (item.rows ? `${item.rows.length}건 찾음` : "확인 대기")}</span>
        </div>
      ))}
      {hasUnfinished && (
        <button type="button" onClick={readPhotos} disabled={pending}
          className="min-h-11 rounded-[10px] border border-line bg-card font-bold disabled:opacity-50">
          {pending ? "처리 중…" : files.some((item) => item.error) ? "남은 사진 다시 읽기" : "내역 읽기"}
        </button>
      )}
      {files.some((file) => file.duplicateCheckUnavailable) && (
        <p role="status" className="text-sm text-muted">기존 기록과 비교하지 못한 사진이 있어요. 저장 전에 중복을 확인해 주세요.</p>
      )}
      {rows.length > 0 && (
        <form className="grid gap-2" onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const form = new FormData(event.currentTarget, submitter);
          const trash = form.get("operation") === "trash";
          const selected = rows.filter((row) => form.has(`include-${row.sourceRef}`)).map((row) => {
            const id = row.sourceRef;
            const input = String(form.get(`amount-${id}`) ?? "");
            const amount = /^-?[0-9]+(?:,[0-9]{3})*$/.test(input) ? Number(input.replaceAll(",", "")) : NaN;
            return {
              source_ref: id,
              date: String(form.get(`date-${id}`) ?? ""),
              name: String(form.get(`name-${id}`) ?? "").trim(),
              card: row.card,
              raw: row.raw,
              plea: String(form.get(`plea-${id}`) ?? "").trim(),
              amount: row.canceled ? -Math.abs(amount) : amount,
              is_fixed: parseFixedKind(form.get(`fixed-${id}`)) === "survival",
              fixed_kind: parseFixedKind(form.get(`fixed-${id}`)),
            };
          });
          // Saving is the default; sending to trash must be deliberate.
          if (trash && !window.confirm(`선택한 지출 ${selected.length}건을 휴지통으로 보낼까요? 지출로 등록되지 않아요.`)) return;
          setMessage("");
          startTransition(async () => {
            try {
              const result = await savePhotoEntries(selected, trash);
              if (result.ok) {
                if (trash) setDismissed((current) => new Set([...current, ...selected.map((row) => row.source_ref)]));
                else setFiles((current) => current.filter((item) => !item.rows));
              }
              setMessage(result.message);
            } catch {
              setMessage("저장 결과를 확인하지 못했어요. 다시 시도해 주세요.");
            }
          });
        }}>
          <fieldset disabled={pending} className="grid gap-2">
            <legend className="font-bold">저장 전 확인</legend>
            <button type="submit" name="operation" value="save" hidden />
            {rows.map((row) => {
              const id = row.sourceRef;
              const name = nameFor(row);
              return (
                <fieldset key={id} className="grid gap-2 rounded-[10px] border border-line bg-card p-3">
                  <legend className="sr-only">{row.date ?? "날짜 확인 필요"}</legend>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{row.date ?? "날짜 확인 필요"}</span>
                    <button type="button" aria-label={`${row.raw || "이 항목"} 검토 목록에서 삭제`}
                      title="검토에서 삭제" className="grid size-10 shrink-0 place-items-center rounded-lg bg-red/10 text-red hover:bg-red/20"
                      onClick={() => setDismissed((current) => new Set([...current, id]))}><TrashIcon /></button>
                  </div>
                  {row.yearInferred && <small className="text-muted">캡처에 연도가 없어 선택한 연도를 사용했어요.</small>}
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={`include-${id}`} checked={isSelected(row)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelection((current) => ({ ...current, [id]: checked }));
                      }} />
                    {row.canceled ? "원래 결제를 이미 기록했어요 · 취소액 반영" : `${row.raw || "내역 이름 확인 필요"} · 저장`}
                  </label>
                  {row.duplicate && <p className="text-sm font-bold text-muted">중복 후보 · 같은 거래라면 체크를 풀어 두세요.</p>}
                  {row.needsReview && <p className="text-sm font-bold text-muted">{reviewLabels[row.needsReview]}</p>}
                  {row.canceled && (
                    <p className="text-sm text-muted">승인 취소 · {row.raw || "가맹점 확인 필요"}. 원래 결제를 기록한 적이 없다면 체크하지 않아도 돼요.</p>
                  )}
                  <EntryNameFields aliases={aliases} fixedNames={fixedNames}
                    fields={{ name: `name-${id}`, amount: `amount-${id}`, date: `date-${id}`, fixed: `fixed-${id}`, plea: `plea-${id}` }}
                    initialName={name} initialAmount={row.amount} initialDate={row.date ?? ""} />
                </fieldset>
              );
            })}
            <button name="operation" value="save" disabled={selectedCount === 0} className="min-h-11 rounded-[10px] border border-lime-line bg-lime px-2 font-extrabold disabled:opacity-50">
              {pending ? "처리 중…" : `선택한 항목 ${selectedCount}건 등록`}
            </button>
            <button name="operation" value="trash" formNoValidate
              className="min-h-11 rounded-[10px] border border-red/40 px-2 text-sm font-bold text-red hover:bg-red/10">
              선택한 항목 휴지통으로
            </button>
          </fieldset>
        </form>
      )}
      <ActionResult message={message} />
    </section>
  );
}
