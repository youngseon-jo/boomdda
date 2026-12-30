"use client";

import Image from "next/image";
import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { changeDayReaction, changeEntryReaction } from "@/app/(app)/reaction-actions";
import { BUILTIN_REACTIONS, type GroupEmoji, type ReactionCount } from "@/lib/group-reactions";

type ReactionTarget = { entryId: number } | { userId: string; date: string };

export function RecordReactionPicker({ name, emojis, children, groupId, target, reactions, controls, note, reorderable = false }: {
  name: string; emojis: GroupEmoji[]; children: ReactNode;
  groupId: string; target: ReactionTarget; reactions: ReactionCount[];
  controls?: ReactNode; note?: ReactNode; reorderable?: boolean;
}) {
  const isDayCard = "date" in target;
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const didHold = useRef(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const [visible, updateCount] = useOptimistic(reactions, (current, { value, enabled }: { value: string; enabled: boolean }) => {
    const count = (current.find((item) => item.value === value)?.count ?? 0) + (enabled ? 1 : -1);
    const next = current.filter((item) => item.value !== value);
    if (count > 0) next.push({ value, count, mine: enabled });
    return next;
  });
  const choices = [...BUILTIN_REACTIONS.slice(0, 2).map(({ value, name }) => ({ key: value, name, icon: value })),
    ...emojis.map(({ id, name }) => ({ key: `custom:${id}`, name, icon: <Image unoptimized src={`/api/group-emoji/${id}`} width={24} height={24} className="size-6 object-contain" alt="" /> }))];
  const counts = new Map(visible.map((reaction) => [reaction.value, reaction]));

  useEffect(() => () => { if (hold.current) clearTimeout(hold.current); }, []);

  useEffect(() => {
    const button = trigger.current;
    if (!button || !reorderable) return;
    const close = () => { setOpen(false); didHold.current = true; };
    button.addEventListener("boomdda:reorder-start", close);
    return () => button.removeEventListener("boomdda:reorder-start", close);
  }, [reorderable]);

  function cancelHold() {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
    origin.current = null;
  }

  function toggle(key: string) {
    setOpen(false);
    trigger.current?.focus();
    setMessage("");
    const enabled = !counts.get(key)?.mine;
    start(async () => {
      updateCount({ value: key, enabled });
      const error = "entryId" in target
        ? await changeEntryReaction(groupId, target.entryId, key, enabled)
        : await changeDayReaction(groupId, target.userId, target.date, key, enabled);
      setMessage(error ?? "");
    });
  }

  return (
    <div className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      {isDayCard && children}
      <div className={controls ? "flex min-w-0 items-center gap-1.5" : undefined}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={`${name} 반응 선택`}
        data-reorder-trigger={reorderable ? "" : undefined} title={reorderable ? "길게 눌러 순서 이동. 키보드는 Alt와 위아래 방향키." : undefined}
        className={isDayCard ? "absolute inset-0 h-full w-full touch-pan-y rounded-[15px] focus-visible:outline focus-visible:outline-green-deep" : `${controls ? "min-w-0 shrink" : "block w-full"} touch-pan-y select-none rounded-md text-left hover:bg-soft`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          didHold.current = false;
          if (reorderable) return;
          origin.current = { x: event.clientX, y: event.clientY };
          hold.current = setTimeout(() => { didHold.current = true; setOpen(true); }, 450);
        }}
        onPointerMove={(event) => {
          const point = origin.current;
          if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) cancelHold();
        }}
        onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold}
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => {
          if (event.detail === 0 || !didHold.current) setOpen((current) => !current);
          didHold.current = false;
        }}>
        {!isDayCard && children}
        {!isDayCard && !controls && note}
      </button>
      {controls}
      </div>
      {controls && note}
      {counts.size > 0 && <div className={`relative mt-1 flex w-fit flex-wrap gap-1 ${isDayCard ? "px-[13px] pb-2" : ""}`}>
        {choices.filter(({ key }) => counts.has(key)).map(({ key, name: label, icon }) => {
          const reaction = counts.get(key)!;
          return <button key={key} type="button" disabled={pending} aria-pressed={reaction.mine}
            aria-label={`${label} ${reaction.count}개${reaction.mine ? ", 반응 취소" : ""}`} onClick={() => toggle(key)}
            className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2 text-xs font-semibold ${reaction.mine ? "border-green-deep bg-chip-on" : "border-line bg-soft"}`}>
            <span aria-hidden>{icon}</span> {reaction.count}
          </button>
        })}
      </div>}
      {open && <div id={panelId} role="group" aria-label="항목 반응 선택" className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-36 flex-wrap gap-1 overflow-y-auto rounded-xl border border-line bg-card p-2 shadow-md">
        {choices.map(({ key, name: label, icon }) => (
          <button key={key} type="button" disabled={pending} aria-label={label} aria-pressed={!!counts.get(key)?.mine} title={label}
            onClick={() => toggle(key)} className="grid size-10 place-items-center rounded-lg text-lg hover:bg-soft">
            <span aria-hidden>{icon}</span>
          </button>
        ))}
      </div>}
      {message && <p role="alert" className="text-xs font-semibold text-red">{message}</p>}
    </div>
  );
}
