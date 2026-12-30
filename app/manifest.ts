import type { MetadataRoute } from "next";

// 홈 화면 설치 정보 (PWA). 색은 app/globals.css의 paper 토큰.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "붐따",
    short_name: "붐따",
    description: "돈 아끼자. 안 아끼는 사람 붐따.",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f8f7f1",
    theme_color: "#f8f7f1",
    icons: [
      { src: "/icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
