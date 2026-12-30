"use client";

import { useEffect } from "react";

export function ReactionFeedFocus({ targetId }: { targetId: string }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      if (!target) return;
      const card = target.closest("article");
      // Tall cards can extend past the screen; keep the specific reaction visible.
      const focus = card && card.offsetHeight <= window.innerHeight * 0.8 ? card : target;
      focus.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [targetId]);

  return null;
}
