"use client";
import { type FixedRule, ruleKind, parseFixedKind } from "@/lib/fixed-kind";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { addMissingDays, missingDayRanges, parsePastedLedger } from "@/lib/pasted-ledger";
import { todayKst } from "@/lib/ledger";
import { savePastedEntries } from "../actions";
import { ActionResult } from "@/components/action-result";
import { TrashIcon } from "@/components/trash-icon";
import { EntryNameFields } from "./entry-name-fields";

const REVIEW_BATCH_SIZE = 20;

export function PasteReview({ date, aliases, fixedNames, excel = false }: {
  date: string;
  aliases: { raw_merchant: string; name: string }[];
  fixedNames: FixedRule[];
  excel?: boolean;
}) {
  const [input, setInput] = useState("");
  const [review, setReview] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const [reviewDay, setReviewDay] = useState("");
  const [confirmedGaps, setConfirmedGaps] = useState<string[] | null>(null);
  const [batch, setBatch] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, FormData>>({});
  const [dismissed, setDismissed] = useState<Set<number>>(new Set());
  const [selection, setSelection] = useState<Record<number, boolean>>({});
  const scrollAfterMove = useRef(false);
  const original = review === null ? null : parsePastedLedger(review, date);
  const questions = original && reviewDay ? missingDayRanges(original, reviewDay).filter((range) => range.requiresConfirmation) : [];
  const waitingForAnswers = questions.length > 0 && confirmedGaps === null;
  const parsed = waitingForAnswers ? null : original && reviewDay ? addMissingDays(original, reviewDay, confirmedGaps ?? []) : original;
  const total = parsed?.rows.length ?? 0;
  const batchCount = Math.ceil(total / REVIEW_BATCH_SIZE);
  const draft = drafts[batch];
  const pageRows = (parsed?.rows ?? []).slice(batch * REVIEW_BATCH_SIZE, (batch + 1) * REVIEW_BATCH_SIZE)
    .filter((row) => !dismissed.has(row.line));
  const selectedCount = pageRows.filter((row) => selection[row.line] ?? true).length;
  const field = "min-w-0 w-full rounded-[9px] border border-line bg-card p-2";

  useLayoutEffect(() => {
    if (scrollAfterMove.current) {
      scrollAfterMove.current = false;
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [batch]);

  function rememberBatch(values: FormData) {
    const draftValues = new FormData();
    for (const [name, value] of values) {
      if (/^(include|date|name|amount|fixed|plea)-\d+$/.test(name)) draftValues.append(name, value);
    }
    setDrafts((current) => ({ ...current, [batch]: draftValues }));
  }

  /** 전체 등록: every page in one go (server takes 100 rows per call, so send page by page). */
  function saveAll(form: HTMLFormElement | null) {
    if (!form || !parsed || review === null) return;
    const live = new FormData(form);
    setMessage("");
    startTransition(async () => {
      let saved = 0;
      let skipped = 0;
      for (let b = 0; b < batchCount; b++) {
        const values = b === batch ? live : drafts[b];
        const fd = new FormData();
        fd.set("input", review);
        fd.set("base_date", date);
        if (reviewDay) fd.set("excel_review_day", reviewDay);
        for (const from of confirmedGaps ?? []) fd.append("confirmed_gap", from);
        fd.set("operation", "save");
        let rows = 0;
        for (const row of parsed.rows.slice(b * REVIEW_BATCH_SIZE, (b + 1) * REVIEW_BATCH_SIZE)) {
          if (dismissed.has(row.line)) continue;
          if (values ? !values.has(`include-${row.line}`) : selection[row.line] === false) continue;
          const name = aliases.find((alias) => alias.raw_merchant === row.raw)?.name ?? row.raw;
          fd.set(`include-${row.line}`, "on");
          fd.set(`date-${row.line}`, String(values?.get(`date-${row.line}`) ?? row.date));
          if (row.amount !== 0) {
            fd.set(`name-${row.line}`, String(values?.get(`name-${row.line}`) ?? name));
            const amount = values?.get(`amount-${row.line}`);
            if (typeof amount === "string") fd.set(`amount-${row.line}`, amount);
            fd.set(`fixed-${row.line}`, String(values?.get(`fixed-${row.line}`) ?? ruleKind(fixedNames, name) ?? ""));
            fd.set(`plea-${row.line}`, String(values?.get(`plea-${row.line}`) ?? ""));
          }
          rows++;
        }
        if (!rows) continue;
        try {
          const result = await savePastedEntries(fd);
          if (!result.ok) {
            setMessage(`${b + 1}페이지에서 멈췄어요. ${result.message}${saved ? ` (앞 페이지 ${saved}건은 등록됨)` : ""}`);
            setBatch(b);
            return;
          }
          saved += result.saved ?? 0;
          skipped += result.skipped ?? 0;
        } catch {
          setMessage(`${b + 1}페이지 저장 결과를 확인하지 못했어요. 같은 원문으로 다시 시도하면 이미 등록된 항목은 건너뛰어요.`);
          return;
        }
      }
      setBatch(0);
      setDrafts({});
      setDismissed(new Set());
      setSelection({});
      setInput("");
      setReview(null);
      setMessage(`전체 ${saved}건 등록했어요.${skipped ? ` 이미 등록된 항목 ${skipped}건은 건너뛰었어요.` : ""}`);
    });
  }

  function moveBatch(form: HTMLFormElement | null, target: number) {
    if (!form) return;
    rememberBatch(new FormData(form));
    setMessage("");
    scrollAfterMove.current = true;
    setBatch(target);
  }
  return (
    <section className="grid gap-3">
      {excel ? (
        <label className="grid gap-1 font-bold">
          엑셀 파일
          <input className={field} type="file" accept=".xlsx" disabled={pending} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            setReview(null);
            setMessage("");
            if (!file) return;
            if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 2 * 1024 * 1024) {
              setMessage("2MB 이하의 .xlsx 파일을 선택해 주세요.");
              return;
            }
            startTransition(async () => {
              try {
                const [{ Workbook }, { excelLedgerText }] = await Promise.all([
                  import("exceljs"),
                  import("@/lib/excel-ledger"),
                ]);
                const workbook = new Workbook();
                try {
                  await workbook.xlsx.load(await file.arrayBuffer());
                } catch {
                  setMessage("엑셀 파일을 열 수 없어요. .xlsx 파일인지 확인해 주세요.");
                  return;
                }
                const text = excelLedgerText(workbook);
                if (text.length > 30_000) {
                  setMessage("내역이 너무 길어요. 엑셀을 여러 파일로 나눠 주세요.");
                  return;
                }
                setBatch(0);
                setDrafts({});
                setDismissed(new Set());
                setSelection({});
                setConfirmedGaps(null);
                setReviewDay(todayKst());
                setReview(text);
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "엑셀 파일을 읽지 못했어요.");
              }
            });
          }} />
        </label>
      ) : <>
      <label className="grid gap-1 font-bold">
        가계부 텍스트
        <textarea className={field} rows={6} maxLength={30_000} value={input}
          placeholder={"날짜\t내역\t금액\n2026-05-01\t커피\t4,500\n2026-05-02\t점심\t12,000"}
          disabled={pending} onChange={(event) => { setInput(event.target.value); setReview(null); setMessage(""); }} />
      </label>
      <button type="button" disabled={!input.trim() || pending} onClick={() => {
        if (input === review) return;
        setBatch(0);
        setDrafts({});
        setDismissed(new Set());
        setSelection({});
        setConfirmedGaps(null);
        setReviewDay(todayKst());
        setReview(input);
      }}
        className="min-h-11 rounded-[10px] border border-line bg-card font-bold disabled:opacity-50">내역 확인하기</button>
      </>}
      {waitingForAnswers && (
        <form className="grid gap-2" onSubmit={(event) => {
          event.preventDefault();
          const answers = new FormData(event.currentTarget);
          setConfirmedGaps(questions.filter(({ from }) => answers.get(from) === "zero").map(({ from }) => from));
        }}>
          <h2 className="font-bold">빈 날짜를 확인해 주세요</h2>
          {questions.map(({ from, to, days }) => (
            <fieldset key={from} className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <legend className="px-1 text-sm font-bold">{from} ~ {to} · {days}일</legend>
              <p className="text-sm">이 기간에 지출이 없었나요?</p>
              <label className="flex min-h-10 items-center gap-2">
                <input type="radio" name={from} value="zero" required /> 지출이 없었어요
              </label>
              <label className="flex min-h-10 items-center gap-2">
                <input type="radio" name={from} value="unrecorded" required /> 기록하지 않았어요
              </label>
            </fieldset>
          ))}
          <button className="min-h-11 rounded-[10px] border border-lime-line bg-lime font-extrabold">내역 확인하기</button>
        </form>
      )}
      {parsed && !parsed.rows.length && <p role="status">읽을 수 있는 항목이 없어요.</p>}
      {!!parsed?.unread.length && <p role="status" className="text-sm">읽지 못한 줄 · {parsed.unread.join(", ")}</p>}
      {batchCount > 1 && <p role="status">{batch + 1} / {batchCount} 페이지 · 전체 {total}건</p>}
      {review !== null && parsed && total > 0 && (
        <form key={batch} className="grid gap-2" onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const form = new FormData(event.currentTarget, submitter);
          const trash = form.get("operation") === "trash";
          // Saving is the default; sending to trash must be deliberate (a mis-tap here once trashed a whole month).
          if (trash && !window.confirm(`선택한 지출 ${parsed.rows.filter((row) => row.amount !== 0 && form.has(`include-${row.line}`)).length}건을 휴지통으로 보낼까요? 등록되지 않고, 같은 원문을 다시 붙여 넣어도 건너뛰어요.`)) return;
          setMessage("");
          startTransition(async () => {
            try {
              const result = await savePastedEntries(form);
              if (result.ok) {
                if (trash) {
                  const moved = parsed.rows.filter((row) => row.amount !== 0 && form.has(`include-${row.line}`)).map((row) => row.line);
                  setDismissed((current) => new Set([...current, ...moved]));
                } else if (batch + 1 < batchCount) {
                  rememberBatch(form);
                  scrollAfterMove.current = true;
                  setBatch(batch + 1);
                } else {
                  setBatch(0);
                  setDrafts({});
                  setDismissed(new Set());
                  setSelection({});
                  setInput("");
                  setReview(null);
                }
              }
              setMessage(result.message);
            } catch {
              setMessage("저장 결과를 확인하지 못했어요. 같은 원문으로 다시 시도할 수 있어요.");
            }
          });
        }}>
          <input type="hidden" name="input" value={review} />
          <input type="hidden" name="base_date" value={date} />
          {reviewDay && <input type="hidden" name="excel_review_day" value={reviewDay} />}
          {confirmedGaps?.map((from) => <input key={from} type="hidden" name="confirmed_gap" value={from} />)}
          <fieldset disabled={pending} className="grid gap-2">
            <legend className="font-bold">저장 전 확인</legend>
            <button type="submit" name="operation" value="save" hidden />
            {batchCount > 1 && (
              <button type="button" onClick={(event) => saveAll(event.currentTarget.form)}
                className="min-h-11 rounded-[10px] border border-green-deep bg-[#334933] px-2 font-extrabold text-card">
                {pending ? "처리 중…" : "체크한 항목 전체 페이지 한 번에 등록"}
              </button>
            )}
            {pageRows.map((row) => {
              const name = aliases.find((alias) => alias.raw_merchant === row.raw)?.name ?? row.raw;
              return (
                <fieldset key={row.line} className="grid gap-2 rounded-[10px] border border-line bg-card p-3">
                  <legend className="sr-only">{row.raw}</legend>
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 text-sm font-bold [overflow-wrap:anywhere]">{row.raw}</span>
                    <button type="button" aria-label={`${row.raw} 검토 목록에서 삭제`}
                      title="검토에서 삭제" className="grid size-10 shrink-0 place-items-center rounded-lg bg-red/10 text-red hover:bg-red/20"
                      onClick={() => setDismissed((current) => new Set([...current, row.line]))}><TrashIcon /></button>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={`include-${row.line}`} checked={selection[row.line] ?? true}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelection((current) => ({ ...current, [row.line]: checked }));
                      }} />
                    {row.inferred ? "기록 없는 날 · 빵원 마감" : row.amount === 0 ? "빵원 마감 저장" : "이 항목 저장"}
                  </label>
                  {row.amount === 0 ? (
                    <label className="grid gap-1 font-bold">날짜
                      <input className={field} type="date" name={`date-${row.line}`} defaultValue={String(draft?.get(`date-${row.line}`) ?? row.date)} />
                    </label>
                  ) : (
                    <EntryNameFields aliases={aliases} fixedNames={fixedNames}
                      fields={{ name: `name-${row.line}`, amount: `amount-${row.line}`, date: `date-${row.line}`, fixed: `fixed-${row.line}`, plea: `plea-${row.line}` }}
                      initialName={String(draft?.get(`name-${row.line}`) ?? name)}
                      initialAmount={row.amount}
                      initialAmountText={typeof draft?.get(`amount-${row.line}`) === "string" ? String(draft.get(`amount-${row.line}`)) : undefined}
                      initialDate={String(draft?.get(`date-${row.line}`) ?? row.date)}
                      initialFixed={draft ? parseFixedKind(draft.get(`fixed-${row.line}`)) : undefined}
                      initialPlea={String(draft?.get(`plea-${row.line}`) ?? "")} />
                  )}
                </fieldset>
              );
            })}
            <button name="operation" value="save" disabled={selectedCount === 0} className="min-h-11 rounded-[10px] border border-lime-line bg-lime px-2 font-extrabold disabled:opacity-50">
              {pending ? "처리 중…" : `선택한 항목 ${selectedCount}건 등록`}
            </button>
            {batchCount > 1 && (
              <button type="button" onClick={(event) => saveAll(event.currentTarget.form)}
                className="min-h-11 rounded-[10px] border border-green-deep bg-[#334933] px-2 font-extrabold text-card">
                {pending ? "처리 중…" : "체크한 항목 전체 페이지 한 번에 등록"}
              </button>
            )}
            {batchCount > 1 && (
              <div className="flex flex-wrap gap-2">
                {batch > 0 && (
                  <button type="button" className="min-h-11 flex-1 rounded-[10px] border border-line px-2 font-bold"
                    onClick={(event) => moveBatch(event.currentTarget.form, batch - 1)}>
                    이전 페이지
                  </button>
                )}
                {batch + 1 < batchCount && (
                  <button type="button" className="min-h-11 flex-1 rounded-[10px] border border-line px-2 font-bold"
                    onClick={(event) => moveBatch(event.currentTarget.form, batch + 1)}>
                    이 페이지 건너뛰기
                  </button>
                )}
              </div>
            )}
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
