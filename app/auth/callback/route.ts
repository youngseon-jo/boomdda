import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safePath } from "@/lib/ledger";

// Kakao -> Supabase -> here with ?code=…; trade it for a session cookie.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      let next = "/";
      try {
        // 주소의 next가 우선, 없으면 예전 방식(쿠키). safePath가 같은 사이트 경로만 허용한다.
        next = safePath(searchParams.get("next") || decodeURIComponent(request.cookies.get("bb_next")?.value ?? ""), "/");
      } catch {} // malformed cookie → home
      const response = NextResponse.redirect(`${origin}${next}`);
      response.cookies.delete("bb_next");
      return response;
    }
  }
  return NextResponse.redirect(`${origin}/login?error=1`);
}
