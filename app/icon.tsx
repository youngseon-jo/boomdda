import { appIcon } from "@/lib/app-icon";

// 앱 아이콘 192·512 (→ /icon/192, /icon/512). 설치 정보는 app/manifest.ts.
export function generateImageMetadata() {
  return [192, 512].map((n) => ({ id: String(n), size: { width: n, height: n }, contentType: "image/png" }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  return appIcon(Number(await id));
}
