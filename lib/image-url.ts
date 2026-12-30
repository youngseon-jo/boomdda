const KAKAO = /^(?:[a-z0-9-]+\.)*kakaocdn\.net$/i;

/**
 * 프로필·봇 사진 주소 중 우리 저장소와 카카오만 통과시킨다. 나머지는 null.
 * 주소는 사용자가 API로 직접 넣을 수 있어서, 아무 서버나 불러오면 보는 친구의 IP가 그 서버에 남는다.
 */
export function trustedImageUrl(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    // Kakao can return HTTP profile URLs. Android WebView blocks mixed content.
    const url = new URL(raw.replace(/^http:\/\/(?=(?:[a-z0-9-]+\.)*kakaocdn\.net\/)/i, "https://"));
    const stored = url.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin &&
      /^\/storage\/v1\/object\/public\/(?:avatars|bot-images)\//.test(url.pathname);
    return stored || (url.protocol === "https:" && !url.port && KAKAO.test(url.hostname)) ? url.href : null;
  } catch {
    return null;
  }
}
