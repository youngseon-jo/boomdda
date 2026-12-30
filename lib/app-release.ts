// The Android app (card alerts build) that friends should be on. Raise `code` together with
// android/app/build.gradle versionCode, and push only after that build is live on Play.
export const ANDROID_RELEASE = {
  code: 18,
  version: "0.2.15",
  changes: [
    "앱에서 카드 이용내역 사진을 골라도 내역 읽기가 되지 않던 문제를 고쳤어요.",
    "사진을 여러 장 한 번에 고를 수 있어요.",
  ],
  // 공개본의 예시 주소. 직접 배포하면 이 주소와 위의 code, version을 내 앱에 맞춘다.
  url: "https://play.google.com/store/apps/details?id=com.example.boomdda",
};

/**
 * True when the request comes from an installed card-alerts Android app older than the release.
 * Apps before 0.2.7 send no version at all, so they count as old. The basic build and browsers never do.
 */
export function androidAppOutdated(userAgent: string | null, latest = ANDROID_RELEASE.code) {
  if (!userAgent?.includes("BoomddaAndroid/")) return false;
  const code = /BoomddaApp\/(\d+)/.exec(userAgent)?.[1];
  return code === undefined || Number(code) < latest;
}

/** Where 설정 > 앱 설치 sends Android users. */
export const ANDROID_INSTALL_URL = ANDROID_RELEASE.url;

/** Card alert connection the app reports from 0.2.9 on ("BoomddaCardAlerts/on|off"); null when it does not say. */
export function cardAlertsState(userAgent: string | null) {
  const state = /BoomddaCardAlerts\/(on|off)\b/.exec(userAgent ?? "")?.[1];
  return state === "on" || state === "off" ? state : null;
}
