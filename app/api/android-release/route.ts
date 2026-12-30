import { ANDROID_RELEASE, androidAppOutdated } from "@/lib/app-release";

export function GET(request: Request) {
  const release = androidAppOutdated(request.headers.get("user-agent")) ? ANDROID_RELEASE : null;
  return Response.json(release, { headers: { "Cache-Control": "no-store" } });
}
