"use client";

import { useEffect, useRef, useState } from "react";

/** Checks or unchecks every checkbox named `name` in the same form (including ones joined with `form=`). */
export function SelectAll({ name, label }: { name: string; label: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
      <input type="checkbox" onChange={(event) => {
        const { checked, form } = event.currentTarget;
        for (const box of form?.elements ?? []) if (box instanceof HTMLInputElement && box.type === "checkbox" && box.name === name) box.checked = checked;
      }} />
      {label}
    </label>
  );
}

/** Red bulk submit that stays dimmed until a checkbox named `name` in its form (or joined with `form=`) is checked. */
export function PickedSubmit({ name, label }: { name: string; label: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const recount = () => setCount([...(ref.current?.form?.elements ?? [])]
      .filter((box) => box instanceof HTMLInputElement && box.name === name && box.checked).length);
    document.addEventListener("change", recount);
    return () => document.removeEventListener("change", recount);
  }, [name]);
  return (
    <button ref={ref} disabled={!count}
      className="min-h-11 shrink-0 rounded-[10px] bg-red px-3 text-sm font-bold whitespace-nowrap text-white hover:bg-red/90 disabled:opacity-50">{label}</button>
  );
}
