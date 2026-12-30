"use client";

import { useState } from "react";
import { NUGA_PENDING } from "@/lib/nuga-link";
import { createClient } from "@/lib/supabase/client";

/** next: same-site path to return to after login (kept in a short cookie; the callback validates it). */
export function KakaoButton({ next }: { next?: string } = {}) {
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    // 요청에는 지출 이름과 금액이 있어 로그인 주소에 싣지 않고 이 탭에만 둔다.
    if (next === "/link/nuga" && location.hash) try { sessionStorage.setItem(NUGA_PENDING, location.hash); } catch {} // 못 두면 돌아가기 버튼으로 안내한다
    if (next) document.cookie = `bb_next=${encodeURIComponent(next)}; path=/; max-age=600; samesite=lax`;
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "kakao",
      // next도 돌아오는 주소에 싣는다: 아이폰은 카톡 브라우저↔사파리를 오가며 쿠키가 사라질 수 있음.
      options: { redirectTo: `${window.location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}` },
    });
    if (error) setBusy(false);
  }

  return (
    <button
      type="button"
      onClick={signIn}
      disabled={busy}
      className="w-full rounded-xl bg-[#FEE500] px-4 py-3 font-semibold text-black/85 disabled:opacity-60"
    >
      {busy ? "카카오로 이동 중…" : "카카오로 시작하기"}
    </button>
  );
}
