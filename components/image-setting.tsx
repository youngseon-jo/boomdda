"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { limeButton } from "@/lib/button-styles";
import { clampOffset, cropRect, cropScale } from "@/lib/image-crop";
import { trustedImageUrl } from "@/lib/image-url";

const VIEW = 260; // crop frame, px
const OUT = 512; // saved image edge, px

/**
 * Pick → 사진 맞추기(drag, zoom, square crop) → preview → 저장 / 취소, plus optional 기본으로 되돌리기.
 * Uploads to `${bucket}/${folder}/…` (storage policies decide who may), then hands the public URL to `save`.
 */
export function ImageSetting({
  bucket,
  folder,
  current,
  fallback,
  save,
  notice,
  label,
  canReset = false,
  resetLabel = "기본으로 되돌리기",
  compact = false,
}: {
  bucket: string;
  folder: string;
  current: string | null;
  fallback: React.ReactNode;
  save: (url: string | null) => Promise<void>;
  notice?: string;
  label: string;
  canReset?: boolean;
  resetLabel?: string;
  compact?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useId();
  const cropTitle = useId();
  const cropDialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const [source, setSource] = useState<{ url: string; type: string } | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const shown = remove ? null : preview ?? trustedImageUrl(current);
  const scale = natural ? cropScale(natural.w, natural.h, VIEW, zoom) : 0;

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  useEffect(() => {
    if (!source) return;
    cropDialog.current?.showModal();
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  function pick(f: File | undefined) {
    setError("");
    if (!f) return;
    // The crop is saved at 512px, so a large original is fine.
    if (!f.type.startsWith("image/") || f.size > 20 * 1024 * 1024) return setError("20MB 이하 이미지만 올릴 수 있어요.");
    setNatural(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setSource({ url: URL.createObjectURL(f), type: f.type });
  }

  function closeCrop() {
    cropDialog.current?.close();
    setSource(null);
    if (input.current) input.current.value = "";
  }

  function move(x: number, y: number, nextZoom = zoom) {
    if (natural) setOffset(clampOffset(x, y, natural.w, natural.h, VIEW, nextZoom));
  }

  function changeZoom(value: number) {
    const next = Math.min(4, Math.max(1, value));
    setZoom(next);
    move(offset.x, offset.y, next);
  }

  function applyCrop() {
    if (!source || !natural || !image.current) return;
    const { sx, sy, side } = cropRect(offset.x, offset.y, natural.w, natural.h, VIEW, zoom);
    const size = Math.max(1, Math.min(OUT, Math.round(side)));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return setError("사진을 자르지 못했어요.");
    context.drawImage(image.current, sx, sy, side, side, 0, 0, size, size);
    // PNG keeps transparency; photos become JPEG to stay small.
    const type = source.type === "image/png" ? "image/png" : "image/jpeg";
    canvas.toBlob((blob) => {
      if (!blob) return setError("사진을 자르지 못했어요.");
      setRemove(false);
      setFile(new File([blob], type === "image/png" ? "image.png" : "image.jpg", { type }));
      setPreview(URL.createObjectURL(blob));
      closeCrop();
    }, type, 0.9);
  }

  function cancel() {
    setFile(null);
    setPreview(null);
    setRemove(false);
    setError("");
    if (input.current) input.current.value = "";
  }

  function commit(reset = false) {
    start(async () => {
      try {
        let url: string | null = null;
        if (!reset && file) {
          const path = `${folder}/${Date.now()}.${file.name.split(".").pop() || "png"}`;
          const supabase = createClient();
          const up = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type });
          if (up.error) throw up.error;
          url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
        }
        await save(url);
        cancel();
      } catch {
        setError("저장하지 못했어요. 권한이나 네트워크를 확인해 주세요.");
      }
    });
  }

  return (
    <div className={compact ? "relative grid gap-1" : "grid gap-2 py-2"}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative size-14 shrink-0">
          <span className="block size-14 overflow-hidden rounded-full">
          {shown ? (
            // Local preview blob or public Storage URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="" className="size-14 object-cover" />
          ) : (
            fallback
          )}
          </span>
          {compact && <button type="button" aria-label="프로필 사진 옵션" aria-haspopup="dialog" disabled={pending}
            className="absolute inset-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-deep"
            onClick={() => dialog.current?.showModal()}>
            <span aria-hidden className="absolute right-0 bottom-0 grid size-[22px] place-items-center rounded-full border-2 border-white bg-[#1c2430] text-[11px] text-white">▣</span>
          </button>}
        </div>
        {!compact && <label className="cursor-pointer rounded-[9px] border border-line bg-card px-3 py-2 text-sm font-bold">
          {label}
          <input ref={input} type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </label>}
        {!compact && canReset && current && !preview && (
          <button type="button" disabled={pending} onClick={() => commit(true)} className="text-sm font-bold text-muted underline">
            {resetLabel}
          </button>
        )}
      </div>
      {compact && <>
        <input ref={input} type="file" accept="image/*" aria-label={label} hidden onChange={(event) => {
          const chosen = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          pick(chosen);
        }} />
        <dialog ref={dialog} aria-labelledby={dialogTitle}
          className="mx-auto mt-auto mb-0 w-full max-w-[486px] rounded-t-[23px] bg-card p-4 pb-[max(18px,env(safe-area-inset-bottom))] text-ink backdrop:bg-black/35">
          <h2 id={dialogTitle} className="mb-2 text-base font-black">프로필 사진</h2>
          <div className="grid gap-1">
            <button type="button" className="min-h-11 rounded-lg bg-soft px-3 text-left text-sm font-bold" onClick={() => {
              dialog.current?.close();
              input.current?.click();
            }}>사진 변경</button>
            {canReset && (preview || (current && !remove)) && <button type="button" className="min-h-11 rounded-lg bg-soft px-3 text-left text-sm font-bold text-red"
              onClick={() => {
                cancel();
                setRemove(!!current);
                dialog.current?.close();
              }}>{resetLabel}</button>}
            <button type="button" className="min-h-11 text-sm font-semibold" onClick={() => dialog.current?.close()}>닫기</button>
          </div>
        </dialog>
      </>}
      <dialog ref={cropDialog} aria-labelledby={cropTitle} onCancel={(event) => { event.preventDefault(); closeCrop(); }}
        className="mx-auto mt-auto mb-0 w-full max-w-[486px] rounded-t-[23px] bg-card p-4 pb-[max(18px,env(safe-area-inset-bottom))] text-ink backdrop:bg-black/35">
        <h2 id={cropTitle} className="text-base font-black">사진 맞추기</h2>
        <p className="mb-3 text-xs text-muted">사진을 끌어 위치를 옮기고, 아래 막대로 크기를 조절해요.</p>
        {source && <div tabIndex={0} role="group" aria-label="사진 위치. 화살표 키로 옮길 수 있어요."
          className="relative mx-auto touch-none select-none overflow-hidden rounded-xl bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-deep"
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start?.id === event.pointerId) move(start.ox + event.clientX - start.x, start.oy + event.clientY - start.y);
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onWheel={(event) => changeZoom(zoom - event.deltaY * 0.002)}
          onKeyDown={(event) => {
            const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
            if (!step) return;
            event.preventDefault();
            move(offset.x + step[0], offset.y + step[1]);
          }}>
          {/* Local blob URL; next/image cannot measure or crop it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={image} src={source.url} alt="" draggable={false} className="absolute max-w-none"
            onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
            onError={() => { closeCrop(); setError("이 사진을 열지 못했어요. JPG·PNG 사진을 골라 주세요."); }}
            style={natural ? {
              width: natural.w * scale, height: natural.h * scale,
              left: VIEW / 2 + offset.x - natural.w * scale / 2, top: VIEW / 2 + offset.y - natural.h * scale / 2,
            } : { opacity: 0 }} />
          <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" />
        </div>}
        <label className="mt-3 grid gap-1 text-sm font-bold">
          크기
          <input type="range" min={1} max={4} step={0.01} value={zoom} disabled={!natural}
            onChange={(event) => changeZoom(Number(event.currentTarget.value))} className="h-11 w-full" />
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" disabled={!natural} onClick={applyCrop} className={limeButton}>적용</button>
          <button type="button" onClick={closeCrop} className="min-h-10 rounded-[10px] border border-line bg-card px-2 font-extrabold">취소</button>
        </div>
      </dialog>
      {notice && <p className="text-xs text-muted">{notice}</p>}
      {(preview || remove) && (
        <div className={compact ? "absolute top-full left-0 z-10 mt-1 grid w-48 gap-1 rounded-lg border border-line bg-card p-2 shadow-md" : "grid gap-2"}>
          {compact && <p role="status" className="text-xs text-muted">{remove ? "저장하면 사진이 삭제돼요." : "새 사진을 선택했어요."}</p>}
          <div className={compact ? "flex gap-1" : "grid grid-cols-2 gap-2"}>
            <button type="button" onClick={() => commit(remove)} disabled={pending} className={limeButton} aria-label={compact ? "프로필 사진 저장" : undefined}>
              {pending ? "저장 중…" : "저장"}
            </button>
            <button type="button" onClick={cancel} disabled={pending} className="min-h-10 rounded-[10px] border border-line bg-card px-2 font-extrabold">
              취소
            </button>
          </div>
          {error && <p role="alert" className="text-xs text-red">{error}</p>}
        </div>
      )}
      {error && !preview && !remove && <p role="alert" className="text-xs text-red">{error}</p>}
    </div>
  );
}
