"use client";

import { useSyncExternalStore } from "react";
import { BBANGWON_PRAISE } from "@/lib/bbangwon-praise";

const storageKey = "bb_bbangwon_praise";
let pageOffset: number | undefined;

function subscribe() {
  return () => {};
}

function getPageOffset() {
  if (pageOffset !== undefined) return pageOffset;
  try {
    const stored = Number(sessionStorage.getItem(storageKey));
    pageOffset = Number.isInteger(stored) && stored >= 0 && stored < BBANGWON_PRAISE.length ? stored : 0;
    sessionStorage.setItem(storageKey, String((pageOffset + 1) % BBANGWON_PRAISE.length));
  } catch {
    pageOffset ??= Math.floor(Math.random() * BBANGWON_PRAISE.length);
  }
  return pageOffset;
}

export function BbangwonPraise({ position }: { position: number }) {
  const offset = useSyncExternalStore(subscribe, getPageOffset, () => 0);
  return (
    <p className="px-[13px] pb-3 pt-2 text-sm font-bold text-green-deep">
      {BBANGWON_PRAISE[(offset + position) % BBANGWON_PRAISE.length]}
    </p>
  );
}
