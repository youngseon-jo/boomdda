"use client";

import { useEffect, useId, useRef, useState } from "react";
import { limeButton } from "@/lib/button-styles";

type Release = { code: number; version: string; changes: readonly string[]; url: string };
const CHECK_INTERVAL_MS = 30_000;

export function UpdatePrompt({ initialRelease }: { initialRelease: Release | null }) {
  const [release, setRelease] = useState(initialRelease);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const deferredKey = release ? `boomdda-update-deferred:${release.code}` : null;
  useEffect(() => {
    const lifetime = new AbortController();
    let checking = false;
    async function checkRelease(event?: Event) {
      if ((event?.type !== "boomdda-app-resume" && document.visibilityState !== "visible") || checking) return;
      checking = true;
      try {
        const response = await fetch("/api/android-release", { cache: "no-store", signal: lifetime.signal });
        if (response.ok) setRelease(await response.json());
      } catch {
        // Keep the last known release until the next successful check.
      } finally {
        checking = false;
      }
    }
    void checkRelease();
    document.addEventListener("visibilitychange", checkRelease);
    window.addEventListener("focus", checkRelease);
    window.addEventListener("boomdda-app-resume", checkRelease);
    const interval = window.setInterval(() => void checkRelease(), CHECK_INTERVAL_MS);
    return () => {
      lifetime.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", checkRelease);
      window.removeEventListener("focus", checkRelease);
      window.removeEventListener("boomdda-app-resume", checkRelease);
    };
  }, []);
  useEffect(() => {
    if (deferredKey && sessionStorage.getItem(deferredKey) !== "1" && !dialog.current?.open) {
      dialog.current?.showModal();
    }
  }, [deferredKey]);
  if (!release || !deferredKey) return null;
  const defer = () => {
    sessionStorage.setItem(deferredKey, "1");
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} aria-labelledby={title} onCancel={defer}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40">
      <h2 id={title} className="mb-1 text-base font-black">업데이트해 주세요!</h2>
      <p className="text-sm text-muted">붐따 {release.version}에서 달라진 점</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {release.changes.map((change) => <li key={change}>{change}</li>)}
      </ul>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={defer} className="min-h-11 rounded-lg border border-line px-4 text-sm font-bold">나중에 하기</button>
        <a href={release.url} className={`${limeButton} grid min-h-11 place-items-center`}>업데이트하기</a>
      </div>
    </dialog>
  );
}
