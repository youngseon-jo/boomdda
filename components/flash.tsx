"use client";

import { useEffect, useState } from "react";

/**
 * 저장 직후 잠깐 뜨는 알림 (화면 아래, 메뉴 위). 서버 동작이 `?done=...`을 붙여 돌려보내면 그 문구를 보여 주고,
 * 2.5초 뒤 사라지며 주소에서 `done`을 지운다(새로고침해도 다시 안 뜨게).
 */
export function Flash({ text }: { text: string | null }) {
  const [shown, setShown] = useState(text);

  useEffect(() => {
    // 같은 문구로 다시 저장해도 새로 보여 준다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShown(text);
    if (!text) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("done");
    window.history.replaceState(window.history.state, "", url);
    const timer = window.setTimeout(() => setShown(null), 2500);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-30 flex justify-center px-4">
      {shown && (
        <p role="status" className="rounded-full bg-hero px-4 py-2.5 text-sm font-bold text-hero-ink shadow-[0_6px_20px_#2c302240]">
          {shown}
        </p>
      )}
    </div>
  );
}
