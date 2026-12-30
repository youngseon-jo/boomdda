import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, BotFace } from "@/components/avatar";

beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example-project.supabase.co"); });
afterEach(() => { vi.unstubAllEnvs(); });

const avatar = (url: string) => renderToStaticMarkup(createElement(Avatar, { url, seed: "a" }));
const bot = (url: string) => renderToStaticMarkup(createElement(BotFace, { url }));
const storage = "https://example-project.supabase.co/storage/v1/object/public";

it("붐따 저장소와 카카오 사진은 그대로 보여 준다", () => {
  expect(avatar(`${storage}/avatars/u/1.jpg`)).toContain(`src="${storage}/avatars/u/1.jpg"`);
  expect(bot(`${storage}/bot-images/g/1.jpg`)).toContain(`src="${storage}/bot-images/g/1.jpg"`);
  expect(avatar("http://k.kakaocdn.net/dn/a.jpg")).toContain('src="https://k.kakaocdn.net/dn/a.jpg"');
});

it("다른 주소는 불러오지 않고 기본 얼굴을 보여 준다", () => {
  for (const url of [
    "https://tracker.example/a.png", "https://kakaocdn.net.tracker.example/a.png", "https://tracker.example/k.kakaocdn.net/a.png",
    "https://k.kakaocdn.net@tracker.example/a.png", "https://other-project.supabase.co/storage/v1/object/public/avatars/u/1.jpg",
    `${storage}/avatars/../../../../../auth/v1/logout`, "//tracker.example/a.png", "data:image/svg+xml,<svg/>", "그냥 글자",
  ]) {
    expect(avatar(url), url).not.toContain("<img");
    expect(bot(url), url).not.toContain("<img");
  }
});
