"use client";

import { useState } from "react";
import { CopyButton } from "@/components/copy-button";

export function SeasonExportButtons({ shareUrl, month, groupId, preview, live = false }: {
  shareUrl: string; month: string; groupId: string; preview: boolean; live?: boolean;
}) {
  const [amounts, setAmounts] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const params = new URLSearchParams({ month, group: groupId, ...(live ? { live: "1" } : {}), ...(amounts ? { amounts: "1" } : {}), ...(preview ? { preview: "1" } : {}) });
  const href = `/api/season-image?${params}`;
  const filename = `boomdda-season-${month}.png`;

  async function save(event: React.MouseEvent<HTMLAnchorElement>) {
    // The Android WebView handles the local authenticated download natively.
    if (navigator.userAgent.includes("BoomddaAndroid/")) return;
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(href, { cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) throw new Error("image");
      const blob = await response.blob();
      const file = new File([blob], filename, { type: "image/png" });
      // iPhone and supported mobile browsers expose Save Image through the system share sheet.
      if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          setMessage("사진을 저장하거나 공유할 수 있어요.");
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage("사진 다운로드를 시작했어요.");
    } catch {
      setMessage("사진을 만들지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2 [&>button]:min-w-0 [&>button]:px-1">
        <CopyButton text={shareUrl} label="붐따 공유하기" shareTitle="붐따" />
        <a href={href} download={filename} onClick={save} aria-busy={busy}
          className="grid min-h-10 min-w-0 place-items-center rounded-[10px] border border-lime-line bg-card px-1 text-center text-sm font-extrabold text-green-deep">
          {busy ? "사진 만드는 중…" : "사진으로 저장하기"}
        </a>
      </div>
      <label className="flex min-h-8 items-center justify-end gap-2 text-xs text-muted">
        <input type="checkbox" checked={amounts} onChange={(event) => setAmounts(event.target.checked)} className="size-4 accent-green" />
        사진에 금액 포함
      </label>
      {message && <p role="status" className="text-center text-xs text-muted">{message}</p>}
    </div>
  );
}
