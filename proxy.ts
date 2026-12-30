import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// The image route returns 404 itself when storage access is denied.
// Icons and the install manifest must load before login (home-screen install, login page tab icon).
const PUBLIC_PATHS = ["/login", "/auth/", "/api/health", "/api/group-emoji/", "/join/", "/manifest.webmanifest", "/icon", "/apple-icon", "/sw.js"];

// Refreshes the Supabase session cookie on every request and sends signed-out users to /login.
export async function proxy(request: NextRequest) {
  // Token-authenticated machine routes: no session cookie to refresh.
  if (request.nextUrl.pathname === "/api/card-push" || request.nextUrl.pathname.startsWith("/api/cron/")) return NextResponse.next();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list, headers) {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  if (!data?.claims && !PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    // 누가먹었어에서 넘어온 요청은 로그인한 뒤 이어서 한다. 주소의 # 뒤는 브라우저가 로그인 화면까지 그대로 들고 간다.
    return NextResponse.redirect(new URL(path === "/link/nuga" ? "/login?next=/link/nuga" : "/login", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
