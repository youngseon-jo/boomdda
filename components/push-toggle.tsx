"use client";

import { useEffect, useState } from "react";
import { removePushSubscription, savePushSubscription } from "@/app/(app)/actions";
import { InstallGuide } from "@/components/install-app";

type State = "loading" | "unsupported" | "samsung" | "needs-install" | "denied" | "on" | "off";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function keyBytes(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

class Stuck extends Error {}

/** Browser push steps can hang silently on some phones: give up and say which step. */
function step<T>(name: string, work: Promise<T>, ms = 10_000) {
  return Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Stuck(name)), ms))]).catch((e) => {
    throw e instanceof Stuck ? e : new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
  });
}

const stuck = (e: unknown) =>
  e instanceof Stuck
    ? `‘${e.message}’ 단계에서 응답이 없어요. 앱을 껐다 켜고 다시 해 주세요.`
    : `알림 설정을 바꾸지 못했어요. (${e instanceof Error ? e.message : "알 수 없는 오류"})`;

/** 밤 9시 마감 잔소리 + 아침 9시 순위 변동 알림 켜기/끄기. 기기(브라우저)마다 따로 켠다. */
export function PushToggle({ className = "" }: { className?: string }) {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState("");
  // Shown while waiting so a hang on one phone tells us which step.
  const [phase, setPhase] = useState("");
  const run = <T,>(name: string, work: Promise<T>, ms?: number) => {
    setPhase(name);
    return step(name, work, ms);
  };

  useEffect(() => {
    (async () => {
      if (!KEY || !("serviceWorker" in navigator)) return setState("unsupported");
      // 삼성 인터넷은 사이트 알림 허용 창이 뜨지 않아 '알림 허용'에서 멈춘다(2026-12 실기기). 크롬은 됨.
      if (/SamsungBrowser/i.test(navigator.userAgent)) return setState("samsung");
      // 아이폰은 홈 화면에 설치한 앱에서만 PushManager가 생긴다.
      if (!("PushManager" in window)) return setState(/iPhone|iPad|iPod/.test(navigator.userAgent) ? "needs-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await step("준비", navigator.serviceWorker.register("/sw.js"));
      setState((await step("확인", reg.pushManager.getSubscription())) ? "on" : "off");
    })().catch((e) => {
      setError(stuck(e));
      setState("off");
    });
  }, []);

  async function toggle() {
    setError("");
    const before = state;
    setState("loading");
    try {
      const reg = await run("준비", navigator.serviceWorker.register("/sw.js"));
      const current = await run("확인", reg.pushManager.getSubscription());
      if (before === "on") {
        if (current) {
          await run("저장", removePushSubscription(current.endpoint));
          await current.unsubscribe();
        }
        return setState("off");
      }
      // 폰 설정에서 이미 허용했으면 묻지 않는다. 묻는 경우만 사람이 누를 시간을 준다.
      if (Notification.permission !== "granted" && (await run("알림 허용", Notification.requestPermission(), 20_000)) !== "granted") return setState("denied");
      const sub = current ?? (await run("구독", reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) })));
      await run("저장", savePushSubscription(sub.toJSON()));
      setState("on");
    } catch (e) {
      setError(stuck(e));
      setState(before === "loading" ? "off" : before);
    } finally {
      setPhase("");
    }
  }

  const on = state === "on";
  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">알림 받기</p>
          <p className="text-xs text-muted">밤 9시에 마감 안 했으면 잔소리, 아침 9시에 순위가 바뀌면 알려 줘요.</p>
        </div>
        {(state === "on" || state === "off" || state === "loading") && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="알림 받기"
            disabled={state === "loading"}
            onClick={toggle}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-green" : "bg-line"}`}
          >
            <span className={`absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
          </button>
        )}
      </div>
      {state === "needs-install" && (
        // div, not p: InstallGuide renders a <dialog>.
        <div className="mt-2 text-xs text-muted">
          아이폰은 홈 화면에 설치한 앱에서만 알림을 받을 수 있어요.{" "}
          <InstallGuide className="font-bold text-ink underline">설치 방법</InstallGuide>
        </div>
      )}
      {state === "loading" && phase && <p className="mt-2 text-xs text-muted">‘{phase}’ 단계 진행 중…</p>}
      {state === "denied" && <p className="mt-2 text-xs text-muted">알림이 차단돼 있어요. 휴대폰 설정에서 이 앱(브라우저)의 알림을 허용해 주세요.</p>}
      {state === "samsung" && <p className="mt-2 text-xs text-muted">삼성 인터넷에서는 알림을 받을 수 없어요. 크롬에서 이 주소를 열어 앱을 다시 설치해 주세요.</p>}
      {state === "unsupported" && <p className="mt-2 text-xs text-muted">이 브라우저에서는 알림을 받을 수 없어요.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-red">{error}</p>}
    </div>
  );
}
