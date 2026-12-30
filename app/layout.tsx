import type { Metadata, Viewport } from "next";
// 한 파일(2MB)이면 폰에서 다 받을 때까지 기본 글꼴로 보인다. 쓰는 글자 조각만 받는 분할판.
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "붐따",
  description: "돈 아끼자. 안 아끼는 사람 붐따.",
  // 아이폰 홈 화면에서 열면 사파리 주소창 없이 앱처럼. (설치 정보는 app/manifest.ts)
  appleWebApp: { capable: true, title: "붐따", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#f8f7f1",
  viewportFit: "cover", // 노치·홈 막대 영역까지 쓰고, 가리는 곳은 env(safe-area-inset-*)로 비운다
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
