"use client";

import { useEffect } from "react";

/** Mirrors the unread count onto the installed app's icon where the browser allows it (iPhone home-screen app, desktop). */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => {
    if (count === 0) {
      (window as Window & { BoomddaNotificationBadge?: { clear: () => void } })
        .BoomddaNotificationBadge?.clear();
    }
    if (!("setAppBadge" in navigator)) return;
    (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
  }, [count]);
  return null;
}
