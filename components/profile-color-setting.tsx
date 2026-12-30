"use client";

import { useId, useState, useTransition } from "react";
import { saveProfileColor } from "@/app/(app)/actions";
import { limeButton } from "@/lib/button-styles";
import { Avatar } from "@/components/avatar";
import { ColorSpectrum, rememberColor } from "@/components/color-spectrum";
import { isProfileColor, PROFILE_COLORS, profileTint, STANDARD_PROFILE_COLORS } from "@/lib/profile-colors";

export function ProfileColorSetting({ name, avatarUrl, userId, groupId, savedColor, canSave }: {
  name: string; avatarUrl: string | null; userId: string; groupId: string; savedColor: string | null; canSave: boolean;
}) {
  const heading = useId();
  const groupName = useId();
  const [color, setColor] = useState(savedColor ?? PROFILE_COLORS[0]);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [chooser, setChooser] = useState<"standard" | "custom" | null>(null);
  const [draft, setDraft] = useState(color);
  const nickname = name || "내 프로필";

  function save(nextColor: string | null) {
    setMessage(null);
    start(async () => {
      try {
        const error = await saveProfileColor(nextColor, groupId);
        if (!error && nextColor === null) {
          setColor(PROFILE_COLORS[0]);
          setChooser(null);
        }
        setMessage({ text: error ?? (nextColor ? "프로필 색상을 저장했어요." : "기본 색으로 돌아갔어요."), failed: !!error });
      } catch {
        setMessage({ text: "프로필 색상을 저장하지 못했어요. 다시 시도해 주세요.", failed: true });
      }
    });
  }

  return (
    <section aria-labelledby={heading} className="mt-2 grid min-w-0 gap-3 border-t border-line pt-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id={heading} className="font-bold">프로필 색상</h2>
          <p className="text-xs text-muted">저장한 색은 이 그룹에서 내 프로필과 카드에 보여요.</p>
        </div>
        <button type="button" disabled={!canSave || pending || color === savedColor} onClick={() => save(color)}
          className={`${limeButton} disabled:opacity-50`}>
          {pending ? "처리 중…" : "색상 저장"}
        </button>
      </div>
      <fieldset className="min-w-0">
        <legend className="sr-only">프로필 색상 선택</legend>
        <div className="flex flex-nowrap justify-between gap-0.5 sm:justify-start">
          {PROFILE_COLORS.map((option, index) => (
            <label key={option} className="grid size-11 cursor-pointer place-items-center rounded-full">
              <input type="radio" name={groupName} value={option} checked={color === option} aria-label={`기본 색상 ${index + 1}`}
                onChange={() => { setColor(option); setChooser(null); }} className="peer sr-only" />
              <span aria-hidden className="grid size-8 place-items-center rounded-full border border-black/10 text-base font-bold text-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
                style={{ backgroundColor: option }}>
                {color === option && "✓"}
              </span>
            </label>
          ))}
          <button type="button" aria-label="색상 추가" aria-expanded={!!chooser} onClick={() => {
            setDraft(color);
            setChooser(chooser ? null : "standard");
          }} className="grid size-11 place-items-center rounded-full">
            <span aria-hidden className="grid size-8 place-items-center rounded-full border border-line bg-soft text-lg font-bold text-ink"
              style={!PROFILE_COLORS.includes(color) ? { backgroundColor: profileTint(color), borderColor: color } : undefined}>＋</span>
          </button>
        </div>
      </fieldset>
      {chooser && <div aria-label="추가 색상 선택" className="grid gap-3 rounded-xl border border-line bg-card p-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-soft p-1">
          {([["standard", "표준"], ["custom", "사용자 지정"]] as const).map(([key, title]) => (
            <button key={key} type="button" aria-pressed={chooser === key} onClick={() => setChooser(key)}
              className={`min-h-9 rounded-lg text-sm font-bold ${chooser === key ? "bg-card text-ink" : "text-muted"}`}>{title}</button>
          ))}
        </div>
        {chooser === "standard" ? <div className="grid grid-cols-8 overflow-hidden rounded-lg border border-line">
          {STANDARD_PROFILE_COLORS.map((option) => <button key={option} type="button" aria-label={`색상 ${option}`}
            aria-pressed={draft.toLowerCase() === option} onClick={() => setDraft(option)}
            className="aspect-square min-w-0 border border-black/5 aria-pressed:relative aria-pressed:z-10 aria-pressed:outline-2 aria-pressed:-outline-offset-2 aria-pressed:outline-ink focus-visible:relative focus-visible:z-10"
            style={{ backgroundColor: option }} />)}
        </div> : <ColorSpectrum initial={draft} original={color} onChange={setDraft} />}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={() => setChooser(null)} className="min-h-10 rounded-lg px-3 text-sm font-semibold">취소</button>
          <button type="button" disabled={!isProfileColor(draft)} onClick={() => {
            setColor(draft.toLowerCase());
            rememberColor(draft.toLowerCase());
            setChooser(null);
          }} className="min-h-10 rounded-lg border border-lime-line bg-lime px-3 text-sm font-bold disabled:opacity-50">적용</button>
        </div>
      </div>}

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold text-muted">하루 카드</p>
          <div className="flex min-h-14 items-center gap-2 rounded-lg border border-line px-2.5 py-2" style={{ backgroundColor: profileTint(color) }}>
            <Avatar url={avatarUrl} seed={userId} />
            <div className="min-w-0 flex-1">
              <strong className="block truncate text-sm text-ink">{nickname}</strong>
              <span className="block text-[11px] text-muted">12.03 · 2건</span>
            </div>
            <span className="shrink-0 text-xs font-bold tabular-nums text-ink">6,200원</span>
          </div>
        </div>
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold text-muted">절약 순위</p>
          <div className="flex min-h-14 items-center gap-2 rounded-lg border border-line bg-soft px-2.5 py-2">
            <span className="shrink-0 text-xs font-extrabold">1</span>
            <span className="grid shrink-0 place-items-center rounded-full border-2 p-0.5" style={{ borderColor: color }}>
              <Avatar url={avatarUrl} seed={userId} />
            </span>
            <strong className="min-w-0 truncate text-sm text-ink">{nickname}</strong>
          </div>
        </div>
      </div>
      {savedColor && <button type="button" disabled={!canSave || pending} onClick={() => save(null)}
        className="min-h-10 justify-self-start rounded-lg border border-line px-3 text-sm font-semibold text-red disabled:opacity-50">색상 지우기</button>}
      {!canSave && <p role="status" className="text-xs text-muted">프로필 색상 저장을 아직 사용할 수 없어요.</p>}
      {message && <p role={message.failed ? "alert" : "status"} className={`text-sm ${message.failed ? "text-red" : "text-green-deep"}`}>{message.text}</p>}
    </section>
  );
}
