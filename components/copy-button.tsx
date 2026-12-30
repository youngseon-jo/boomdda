"use client";

import { useState } from "react";
import { limeButton } from "@/lib/button-styles";

/** Copies `text`; on phones it opens the share sheet when available (카톡으로 바로 보내기). */
export function CopyButton({ text, label = "복사", shareTitle }: { text: string; label?: string; shareTitle?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          if (shareTitle && navigator.share) await navigator.share({ title: shareTitle, url: text });
          else await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {} // share sheet closed or clipboard blocked: nothing to undo
      }}
      className={limeButton}
    >
      {done ? "복사했어요" : label}
    </button>
  );
}
