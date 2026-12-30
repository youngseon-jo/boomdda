"use client";

import Image from "next/image";
import { useId, useRef, useState, useTransition } from "react";
import { deleteGroupEmoji, uploadGroupEmoji } from "@/app/(app)/reaction-actions";
import { encodeGif, sampleFrames } from "@/lib/emoji-gif";
import { EMOJI_MAX_BYTES, EMOJI_MAX_EDGE, type GroupEmoji } from "@/lib/group-reactions";

// shortcut: frames beyond this are sampled before shrinking to bound memory; raise if long GIFs look choppy.
const GIF_MAX_FRAMES = 120;

/** Animated GIF shrunk to fit the emoji limits, or null when this browser cannot decode frames or it still does not fit. */
async function shrinkGif(file: File): Promise<File | null> {
  if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported("image/gif"))) return null;
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: "image/gif" });
  const bitmaps: { image: ImageBitmap; delay: number }[] = [];
  try {
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
    const step = Math.ceil(count / GIF_MAX_FRAMES);
    for (let index = 0; index < count; index++) {
      const { image } = await decoder.decode({ frameIndex: index });
      const delay = (image.duration ?? 100_000) / 1000;
      if (index % step) bitmaps[bitmaps.length - 1].delay += delay;
      else {
        const scale = Math.min(1, EMOJI_MAX_EDGE / Math.max(image.displayWidth, image.displayHeight));
        bitmaps.push({ delay, image: await createImageBitmap(image, {
          resizeWidth: Math.max(1, Math.round(image.displayWidth * scale)),
          resizeHeight: Math.max(1, Math.round(image.displayHeight * scale)), resizeQuality: "high",
        }) });
      }
      image.close();
    }
  } catch {
    return null;
  } finally {
    decoder.close();
  }
  try {
    const { width, height } = bitmaps[0].image;
    const maxEdge = Math.max(width, height);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    for (let edge = maxEdge; edge >= 32; edge = Math.floor(edge / 2)) {
      canvas.width = Math.max(1, Math.round(width * edge / maxEdge));
      canvas.height = Math.max(1, Math.round(height * edge / maxEdge));
      const frames = bitmaps.map(({ image, delay }) => {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return { rgba: context.getImageData(0, 0, canvas.width, canvas.height).data, delay };
      });
      for (const step of [1, 2, 4]) {
        const bytes = encodeGif(sampleFrames(frames, step), canvas.width, canvas.height);
        if (bytes.length <= EMOJI_MAX_BYTES) return new File([bytes], file.name.replace(/\.[^.]*$/, "") + ".gif", { type: "image/gif" });
      }
    }
    return null;
  } finally {
    bitmaps.forEach(({ image }) => image.close());
  }
}

/** File ready to upload; `still` means an animated GIF had to become a still PNG. */
async function prepareEmoji(file: File): Promise<{ file: File; still?: boolean }> {
  if (!file.size) throw new Error("파일이 비어 있어요. 다른 사진을 골라 주세요.");
  const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
  // 서버·저장소는 PNG·GIF만 받는다. 일반 사진(JPG·WebP 등)은 여기서 PNG로 바꿔 올린다.
  const isPng = file.type === "image/png" || /\.png$/i.test(file.name);
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("이 사진을 열지 못했어요. JPG·PNG·GIF 사진을 골라 주세요.");
  });
  try {
    const maxEdge = Math.max(image.width, image.height);
    if ((isPng || isGif) && file.size <= EMOJI_MAX_BYTES && maxEdge <= EMOJI_MAX_EDGE) return { file };
    if (isGif) {
      const gif = await shrinkGif(file);
      if (gif) return { file: gif };
    }
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이미지 크기를 줄이지 못했어요.");
    for (let edge = Math.min(maxEdge, EMOJI_MAX_EDGE); edge >= 1; edge = Math.floor(edge / 2)) {
      canvas.width = Math.max(1, Math.round(image.width * edge / maxEdge));
      canvas.height = Math.max(1, Math.round(image.height * edge / maxEdge));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob && blob.size <= EMOJI_MAX_BYTES) {
        return { file: new File([blob], file.name.replace(/\.[^.]*$/, "") + ".png", { type: "image/png" }), still: isGif };
      }
    }
    throw new Error("이미지 크기를 줄이지 못했어요. 다른 사진을 골라 주세요.");
  } finally {
    image.close();
  }
}

export function GroupEmojiEditor({ groupId, userId, isCreator, emojis }: {
  groupId: string; userId: string; isCreator: boolean; emojis: GroupEmoji[];
}) {
  const [message, setMessage] = useState("");
  const [alert, setAlert] = useState("");
  const [selected, setSelected] = useState<GroupEmoji | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [progress, setProgress] = useState("");
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  function confirmDeletion() {
    if (!selected || pending) return;
    setDeleteError("");
    start(async () => {
      try {
        const error = await deleteGroupEmoji(groupId, selected.id);
        if (error) {
          setDeleteError(error);
          return;
        }
        dialog.current?.close();
        setAlert("");
        setMessage("이모티콘을 삭제했어요.");
      } catch {
        setDeleteError("이모티콘을 삭제하지 못했어요. 다시 시도해 주세요.");
      }
    });
  }

  return (
    <section className="grid gap-2 border-t border-line px-3 py-3">
      <h3 className="font-semibold">그룹 이모티콘 관리 <small className="font-normal text-muted">{emojis.length}/50</small></h3>
      <p className="text-xs text-muted">여러 장을 한꺼번에 고를 수 있어요. 사진과 움직이는 GIF는 이모티콘 크기(512픽셀, 256KB)에 맞게 자동으로 줄여요.</p>
      {emojis.length > 0 && <ul className="flex flex-wrap gap-1.5">
        {emojis.map((emoji) => (
          <li key={emoji.id} className="relative grid size-12 shrink-0 place-items-center rounded-lg border border-line bg-card">
            <Image unoptimized src={`/api/group-emoji/${emoji.id}`} width={34} height={34} alt={emoji.name} className="size-[34px] object-contain" />
            {(isCreator || emoji.uploader === userId) && (
              <button type="button" disabled={pending} aria-haspopup="dialog" aria-label={`${emoji.name} 삭제`}
                className="absolute top-0 right-0 grid size-6 place-items-center rounded-full border border-line bg-card text-red" onClick={() => {
                setSelected(emoji);
                setDeleteError("");
                dialog.current?.showModal();
              }}><span aria-hidden>×</span></button>
            )}
          </li>
        ))}
      </ul>}
      <dialog ref={dialog} aria-labelledby={title} aria-describedby={description}
        onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-card p-4 text-ink shadow-xl backdrop:bg-black/40">
        <h4 id={title} className="mb-3 font-black">이모티콘을 삭제할까요?</h4>
        {selected && <div className="mb-3 flex items-center gap-2 rounded-lg bg-soft p-2 text-sm font-bold">
          <Image unoptimized src={`/api/group-emoji/${selected.id}`} width={32} height={32} alt="" className="size-8 object-contain" />
          {selected.name}
        </div>}
        <p id={description} className="text-sm">이 이모티콘으로 달린 그룹 반응도 함께 삭제돼요. 삭제하면 되돌릴 수 없어요.</p>
        {deleteError && <p role="alert" className="mt-2 text-sm font-semibold text-red">{deleteError}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={() => dialog.current?.close()}
            className="min-h-11 rounded-lg border border-line px-4 text-sm font-bold">취소</button>
          <button type="button" disabled={pending || !selected} onClick={confirmDeletion}
            className="min-h-11 rounded-lg bg-red px-4 text-sm font-extrabold text-white disabled:opacity-50">
            {pending ? "삭제 중…" : "이모티콘 삭제"}
          </button>
        </div>
      </dialog>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
        {pending ? (progress ? `${progress} 올리는 중…` : "처리 중…") : "이모티콘 파일 선택"}
        <input type="file" accept="image/*" multiple disabled={pending || emojis.length >= 50}
          className="w-full min-w-0 rounded-lg border border-line p-2 text-sm"
          onChange={(event) => {
            const input = event.currentTarget;
            const files = Array.from(input.files ?? []);
            if (!files.length) return;
            input.value = "";
            setMessage("");
            setAlert("");
            start(async () => {
              const queue = files.slice(0, Math.max(0, 50 - emojis.length));
              const failed: string[] = [];
              const still: string[] = [];
              let added = 0;
              for (const [index, file] of queue.entries()) {
                setProgress(`${index + 1}/${queue.length}`);
                try {
                  const prepared = await prepareEmoji(file);
                  const data = new FormData();
                  data.set("image", prepared.file);
                  const error = await uploadGroupEmoji(groupId, data);
                  if (error) failed.push(`${file.name}: ${error}`);
                  else {
                    added++;
                    if (prepared.still) still.push(file.name);
                  }
                } catch (error) {
                  failed.push(`${file.name}: ${error instanceof Error ? error.message : "이모티콘을 올리지 못했어요. 잠시 후 다시 시도해 주세요."}`);
                }
              }
              setProgress("");
              const skipped = files.length - queue.length;
              setMessage([
                files.length === 1 ? (added ? "그룹 이모티콘을 등록했어요." : "") : `${files.length}개 중 ${added}개를 등록했어요.`,
                skipped ? `50개까지만 등록할 수 있어 ${skipped}개는 건너뛰었어요.` : "",
                still.length ? `움직임 없이 올렸어요: ${still.join(", ")}` : "",
              ].filter(Boolean).join(" "));
              setAlert(failed.join("\n"));
            });
          }} />
      </label>
      {alert && <p role="alert" className="whitespace-pre-line rounded-lg border border-red/30 bg-red/10 p-2 text-sm font-semibold text-red">{alert}</p>}
      {message && <p role="status" className="text-sm font-semibold">{message}</p>}
    </section>
  );
}
