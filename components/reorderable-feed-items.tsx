"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { reorderDayEntries } from "@/app/(app)/actions";

const HOLD_MS = 600;
const MOVE_TOLERANCE = 10;

type Point = { x: number; y: number };
type Gesture = {
  id: number;
  origin: Point;
  current: Point;
  row: HTMLElement;
  timer: ReturnType<typeof setTimeout>;
  original: number[];
  active: boolean;
  ghost: HTMLElement | null;
  offset: number;
  frame: number;
  stop: () => void;
};

export function ReorderableFeedItems({ date, ids, children, enabled }: {
  date: string; ids: number[]; children: ReactNode[]; enabled: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const ignoreClick = useRef(false);
  const [order, setOrder] = useState(ids);
  const orderRef = useRef(ids);
  const [dragged, setDragged] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const currentIds = ids.join(",");
  // Remount the wrapper from the server if membership/order changes. The
  // optimistic order lives here only until the server has saved the new order.
  const nodes = new Map(ids.map((id, index) => [id, children[index]]));
  const visible = enabled ? order.filter(id => nodes.has(id)) : ids;

  useEffect(() => {
    const element = list.current;
    if (!element || !enabled || pending || ids.length < 2) return;
    const root: HTMLUListElement = element;

    const rows = () => Array.from(root.querySelectorAll<HTMLElement>(":scope > li[data-entry-id]"));
    const setCurrent = (next: number[]) => { orderRef.current = next; setOrder(next); };
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

    function save(next: number[], previous: number[]) {
      if (same(next, previous)) return;
      setMessage("");
      startTransition(async () => {
        try {
          const error = await reorderDayEntries(date, next);
          if (error) { setCurrent(previous); setMessage(error); }
          else setMessage("순서를 저장했어요.");
        } catch {
          setCurrent(previous);
          setMessage("순서를 저장하지 못했어요. 다시 시도해 주세요.");
        }
      });
    }

    function cleanup(cancel: boolean, suppress = true) {
      const drag = gesture.current;
      if (!drag) return;
      clearTimeout(drag.timer);
      cancelAnimationFrame(drag.frame);
      drag.stop();
      drag.ghost?.remove();
      drag.row.removeAttribute("data-dragging");
      gesture.current = null;
      if (drag.active) {
        root.removeAttribute("data-reordering");
        setDragged(null);
        if (cancel) setCurrent(drag.original);
        else save(orderRef.current, drag.original);
        if (suppress) {
          ignoreClick.current = true;
          window.setTimeout(() => { ignoreClick.current = false; }, 400);
        }
      }
    }

    function updatePosition() {
      const drag = gesture.current;
      if (!drag?.active || !drag.ghost) return;
      drag.ghost.style.transform = `translateY(${drag.current.y - drag.origin.y}px)`;
      const center = drag.current.y - drag.offset + drag.ghost.offsetHeight / 2;
      const others = rows().filter(row => Number(row.dataset.entryId) !== drag.id);
      const index = others.filter(row => {
        const rect = row.getBoundingClientRect();
        return center > rect.top + rect.height / 2;
      }).length;
      const next = orderRef.current.filter(id => id !== drag.id);
      next.splice(index, 0, drag.id);
      if (!same(next, orderRef.current)) setCurrent(next);
    }

    function tick() {
      const drag = gesture.current;
      if (!drag?.active) return;
      // Let a long card scroll with the finger near the viewport edges.
      const edge = 68;
      const amount = drag.current.y < edge ? -12 : drag.current.y > window.innerHeight - edge ? 12 : 0;
      if (amount) {
        const bounds = root.getBoundingClientRect();
        if ((amount < 0 && bounds.top < edge) || (amount > 0 && bounds.bottom > window.innerHeight - edge)) window.scrollBy(0, amount);
      }
      updatePosition();
      drag.frame = requestAnimationFrame(tick);
    }

    function activate() {
      const drag = gesture.current;
      if (!drag) return;
      drag.active = true;
      root.dataset.reordering = "true";
      const rect = drag.row.getBoundingClientRect();
      drag.offset = drag.origin.y - rect.top;
      const ghost = drag.row.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("id");
      ghost.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
      ghost.querySelectorAll("details").forEach(element => { element.open = false; });
      ghost.setAttribute("inert", "");
      ghost.setAttribute("aria-hidden", "true");
      ghost.classList.remove("plea-profile-highlight");
      Object.assign(ghost.style, {
        position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`,
        margin: "0", zIndex: "9999", pointerEvents: "none", background: "#fffefa",
        borderRadius: "10px", border: "1px solid #9eaf68", boxShadow: "0 5px 16px #242d2433",
        opacity: "1", listStyle: "none",
      });
      document.body.appendChild(ghost);
      drag.ghost = ghost;
      drag.row.dataset.dragging = "true";
      drag.row.querySelector("[data-reorder-trigger]")?.dispatchEvent(new Event("boomdda:reorder-start"));
      setDragged(drag.id);
      drag.frame = requestAnimationFrame(tick);
    }

    function move(point: Point, event: Event) {
      const drag = gesture.current;
      if (!drag) return;
      drag.current = point;
      if (!drag.active) {
        if (Math.hypot(point.x - drag.origin.x, point.y - drag.origin.y) > MOVE_TOLERANCE) cleanup(true, false);
        return;
      }
      if (event.cancelable) event.preventDefault();
    }

    function begin(target: EventTarget | null, point: Point, stop: () => void) {
      if (!(target instanceof HTMLElement || target instanceof SVGElement)) return false;
      const row = target.closest<HTMLElement>("li[data-entry-id]");
      if (!row || row.parentElement !== root) return false;
      // A long press anywhere on the visible row starts a drag, including its menu trigger.
      // Open popup contents and editable controls keep their own interactions.
      if (target.closest("details > :not(summary), [role=group], dialog, input, select, textarea")) return false;
      cleanup(true, false);
      ignoreClick.current = false;
      const id = Number(row.dataset.entryId);
      gesture.current = {
        id, origin: point, current: point, row, timer: setTimeout(activate, HOLD_MS),
        original: [...orderRef.current], active: false, ghost: null, offset: 0, frame: 0, stop,
      };
      return true;
    }

    function pointerDown(event: PointerEvent) {
      if (event.pointerType === "touch" || event.button !== 0) return;
      const onMove = (next: PointerEvent) => { if (next.pointerId === event.pointerId) move({ x: next.clientX, y: next.clientY }, next); };
      const onUp = (next: PointerEvent) => { if (next.pointerId === event.pointerId) cleanup(false); };
      const onCancel = (next: PointerEvent) => { if (next.pointerId === event.pointerId) cleanup(true); };
      const stop = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
      };
      if (begin(event.target, { x: event.clientX, y: event.clientY }, stop)) {
        window.addEventListener("pointermove", onMove, { passive: false });
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
      }
    }

    function touchStart(event: TouchEvent) {
      if (event.touches.length !== 1) { cleanup(true); return; }
      const touch = event.touches[0];
      const onMove = (next: TouchEvent) => {
        if (next.touches.length !== 1) { cleanup(true); return; }
        const point = Array.from(next.touches).find(item => item.identifier === touch.identifier);
        if (point) move({ x: point.clientX, y: point.clientY }, next);
      };
      const onEnd = (next: TouchEvent) => {
        if (!Array.from(next.changedTouches).some(item => item.identifier === touch.identifier)) return;
        if (gesture.current?.active) {
          if (next.cancelable) next.preventDefault();
          // Suppress the page's horizontal month swipe for a reorder gesture.
          next.stopPropagation();
        }
        cleanup(false);
      };
      const onCancel = () => cleanup(true);
      const stop = () => {
        root.removeEventListener("touchmove", onMove);
        root.removeEventListener("touchend", onEnd);
        root.removeEventListener("touchcancel", onCancel);
      };
      if (begin(event.target, { x: touch.clientX, y: touch.clientY }, stop)) {
        root.addEventListener("touchmove", onMove, { passive: false });
        root.addEventListener("touchend", onEnd, { passive: false });
        root.addEventListener("touchcancel", onCancel);
      }
    }

    function keys(event: KeyboardEvent) {
      if (event.key === "Escape" && gesture.current?.active) { cleanup(true); return; }
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || !(event.target instanceof HTMLElement)) return;
      const row = event.target.closest<HTMLElement>("li[data-entry-id]");
      if (!row || !event.target.hasAttribute("data-reorder-trigger")) return;
      const previous = [...orderRef.current];
      const index = previous.indexOf(Number(row.dataset.entryId));
      const destination = index + (event.key === "ArrowUp" ? -1 : 1);
      if (destination < 0 || destination >= previous.length) return;
      event.preventDefault();
      const next = [...previous];
      [next[index], next[destination]] = [next[destination], next[index]];
      setCurrent(next);
      save(next, previous);
    }

    root.addEventListener("pointerdown", pointerDown);
    root.addEventListener("touchstart", touchStart, { passive: true });
    root.addEventListener("keydown", keys);
    const contextMenu = (event: Event) => { if (gesture.current) event.preventDefault(); };
    root.addEventListener("contextmenu", contextMenu);
    const nativeDrag = (event: DragEvent) => { if (gesture.current) event.preventDefault(); };
    root.addEventListener("dragstart", nativeDrag);
    return () => {
      root.removeEventListener("pointerdown", pointerDown);
      root.removeEventListener("touchstart", touchStart);
      root.removeEventListener("keydown", keys);
      root.removeEventListener("contextmenu", contextMenu);
      root.removeEventListener("dragstart", nativeDrag);
      cleanup(true, false);
    };
  // ids is represented by a stable signature; wrapper is remounted if it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, currentIds, enabled, pending]);

  return <>
    <ul ref={list} className={`px-[13px] pt-1 pb-2 ${enabled ? "feed-reorder-list" : ""}`}
      data-dragged={dragged ?? undefined} aria-busy={pending}
      onClickCapture={event => {
        if (ignoreClick.current) {
          ignoreClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}>
      {visible.map(id => nodes.get(id))}
    </ul>
    {message && <p role="status" className="px-3 pb-2 text-xs text-muted">{message}</p>}
  </>;
}
