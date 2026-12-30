"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { limeButton } from "@/lib/button-styles";
import { ANDROID_INSTALL_URL } from "@/lib/app-release";

type Platform = "android" | "ios";

const STANDALONE = "(display-mode: standalone)";
// The Android app's WebView is not "standalone" but is already the installed app.
const isStandalone = () => window.matchMedia(STANDALONE).matches || (navigator as { standalone?: boolean }).standalone === true ||
  /BoomddaApp\//.test(navigator.userAgent);
const subscribeStandalone = (onChange: () => void) => {
  const media = window.matchMedia(STANDALONE);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};
/** 설치한 앱(홈 화면 아이콘)으로 열었는지. 서버에선 모르므로 일단 숨겼다가 화면이 뜬 뒤 판단한다. */
const useStandalone = () => useSyncExternalStore(subscribeStandalone, isStandalone, () => true);

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isKakaoInApp = () => /KAKAOTALK/i.test(navigator.userAgent);

const STEPS: Record<Platform, { title: string; steps: string[]; note: string }> = {
  android: {
    title: "안드로이드",
    steps: ["아래 ‘Play 스토어에서 설치’를 눌러요.", "Play 스토어에서 붐따를 설치해요.", "설치한 붐따를 열고 카카오로 로그인해요."],
    note: "아직 테스트 중이라, 테스터로 등록된 계정에서만 설치 화면이 열려요.",
  },
  ios: {
    title: "아이폰",
    steps: ["사파리로 이 페이지를 열어요.", "아래쪽 공유 버튼(네모 위 화살표)을 눌러요.", "아래로 내려 ‘홈 화면에 추가’ → 오른쪽 위 ‘추가’를 눌러요."],
    note: "크롬이나 다른 앱 안에서는 메뉴가 없을 수 있어요. 사파리에서 해 주세요.",
  },
};

/** "설치 방법" 버튼 + 안드로이드·아이폰 안내 시트. 설치한 앱으로 열었으면 아무것도 안 보인다. 설치는 https(배포 주소)에서만 된다. */
export function InstallGuide({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const standalone = useStandalone();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Platform>("android");
  const [inApp, setInApp] = useState(false);

  useEffect(() => {
    // Android installs come from Play now, so Chrome's own "install web app" prompt stays hidden.
    const onPrompt = (e: Event) => e.preventDefault();
    const onInstalled = () => dialog.current?.close();
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (standalone) return null;
  const guide = STEPS[tab];
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setTab(isIos() ? "ios" : "android");
          setInApp(isKakaoInApp());
          dialog.current?.showModal();
        }}
      >
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="install-title"
        className="mx-auto mt-auto mb-0 max-h-[90dvh] w-full max-w-[640px] overflow-y-auto rounded-t-[23px] bg-card px-[17px] pt-3.5 pb-[max(18px,env(safe-area-inset-bottom))] text-left text-ink"
      >
        <h2 id="install-title" className="text-base font-bold">앱으로 설치하기</h2>
        <p className="mt-1 text-sm text-muted">홈 화면 아이콘으로 바로 열리고, 주소창 없이 앱처럼 써요.</p>

        {inApp && (
          <p role="alert" className="mt-3 rounded-lg bg-red/10 px-3 py-2.5 text-sm text-red">
            카카오톡 안에서 열었어요. 여기서는 설치가 안 돼요. ⋮ (또는 공유) → ‘다른 브라우저로 열기’를 누른 뒤 다시 해 주세요.
          </p>
        )}

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-soft p-1">
          {(Object.keys(STEPS) as Platform[]).map((key) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
              className={`min-h-10 rounded-lg text-sm font-bold ${tab === key ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
              {STEPS[key].title}
            </button>
          ))}
        </div>

        {tab === "android" && (
          <a href={ANDROID_INSTALL_URL} target="_blank" rel="noopener noreferrer"
            className={`${limeButton} mt-3 flex w-full items-center justify-center`}>
            Play 스토어에서 설치
          </a>
        )}

        <ol className="mt-3 grid gap-2.5">
          {guide.steps.map((step, i) => (
            <li key={step} className="flex items-start gap-2.5 text-[15px] leading-snug">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-hero text-xs font-bold text-hero-ink">{i + 1}</span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">{guide.note}</p>

        <button type="button" onClick={() => dialog.current?.close()} className="mt-4 min-h-11 w-full rounded-[10px] border border-line bg-card font-extrabold">
          닫기
        </button>
      </dialog>
    </>
  );
}

/** 설정의 "앱 설치" 줄. 설치한 앱으로 열었으면 숨긴다. */
export function InstallApp({ className = "" }: { className?: string }) {
  if (useStandalone()) return null;
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <strong className="font-semibold">앱 설치</strong>
        <p className="mt-0.5 text-xs text-muted">홈 화면에 추가하면 앱처럼 열려요.</p>
      </div>
      <InstallGuide className={`${limeButton} shrink-0`}>설치 방법</InstallGuide>
    </div>
  );
}
