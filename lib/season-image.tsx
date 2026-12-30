import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { won } from "@/lib/ledger";
import type { Season } from "@/lib/season";

const palette = { paper: "#f8f7f1", card: "#fffefa", ink: "#20231e", muted: "#5f6559", line: "#e4e1d7", hero: "#242d24", lime: "#e5f49d" };

async function avatarImage(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw.replace(/^http:\/\/(?=(?:[a-z0-9-]+\.)*kakaocdn\.net\/)/i, "https://"));
    const storageHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname;
    const allowed = (url.hostname === storageHost && url.pathname.startsWith("/storage/v1/object/public/avatars/")) ||
      /^(?:[a-z0-9-]+\.)*kakaocdn\.net$/i.test(url.hostname);
    if (url.protocol !== "https:" || url.port || !allowed) return null;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000), cache: "no-store" });
    const type = response.headers.get("content-type")?.split(";")[0];
    if (!response.ok || !type || !["image/jpeg", "image/png"].includes(type)) return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 2_097_152) return null;
    return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function seasonImage({ month, groupName, season, amounts, live = false }: {
  month: string; groupName: string; season: Season; amounts: boolean; live?: boolean;
}) {
  const font = await readFile(join(process.cwd(), "node_modules/pretendard/dist/public/static/alternative/Pretendard-Bold.ttf"));
  const avatars = await Promise.all(season.rows.map((row) => avatarImage(row.avatarUrl)));
  const cards = [
    ["👑", "절약왕", season.saver],
    ["🍞", "빵원왕", season.bbangwonKing],
    ["💸", "거지..될거야?", season.last],
  ] as const;
  const rowHeight = 92;
  const height = 480 + Math.max(1, season.rows.length) * rowHeight;
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: "32px", background: palette.paper, color: palette.ink, fontFamily: "Pretendard" }}>
      <div style={{ display: "flex", justifyContent: "center", fontSize: 42 }}>{month.slice(0, 4)}년 {Number(month.slice(5))}월 {live ? "실시간 순위 경쟁" : "시즌 결과"}</div>
      <div style={{ display: "flex", justifyContent: "center", fontSize: 24, color: palette.muted, marginTop: 6 }}>{groupName}</div>
      <div style={{ display: "flex", gap: 14, marginTop: 24 }}>
        {cards.map(([icon, title, rows]) => (
          <div key={title} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flex: 1, height: 156, padding: 12, border: `2px solid ${palette.line}`, borderRadius: 20, background: palette.card, gap: 7 }}>
            <div style={{ display: "flex", fontSize: 36 }}>{icon}</div>
            <div style={{ display: "flex", fontSize: 22, color: palette.muted }}>{title}</div>
            <div style={{ display: "flex", textAlign: "center", fontSize: rows.length > 2 ? 17 : 25, maxHeight: 46, overflow: "hidden" }}>{rows.length ? rows.map((row) => row.nickname).join(", ") : "없음"}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 20, padding: "12px 20px", minHeight: 62, borderRadius: 18, background: palette.hero, color: palette.card, fontSize: 23 }}>🤖 {season.line}</div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 20, border: `2px solid ${palette.line}`, borderRadius: 20, overflow: "hidden", background: palette.card }}>
        {season.rows.length === 0 && <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: rowHeight, color: palette.muted, fontSize: 24 }}>아직 마감한 그룹원이 없어요.</div>}
        {season.rows.map((row, index) => (
          <div key={row.userId} style={{ display: "flex", alignItems: "center", gap: 18, height: rowHeight, padding: "12px 22px", borderBottom: index < season.rows.length - 1 ? `2px solid ${palette.line}` : "0", background: row.rank === 1 ? "#f1f3e6" : palette.card }}>
            <div style={{ display: "flex", width: 106, fontSize: 26 }}>{row.tied ? "공동 " : ""}{row.rank}등</div>
            {avatars[index] ? (
              // eslint-disable-next-line @next/next/no-img-element -- ImageResponse supports plain img
              <img src={avatars[index]!} width={56} height={56} style={{ borderRadius: 28, objectFit: "cover" }} alt="" />
            ) : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 56, height: 56, borderRadius: 28, background: palette.lime, fontSize: 24 }}>{Array.from(row.nickname)[0] ?? "?"}</div>}
            <div style={{ display: "flex", flex: 1, fontSize: 28, overflow: "hidden" }}>{row.nickname}</div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", fontSize: 26 }}>
              {amounts && <div style={{ display: "flex" }}>{won(row.total)}</div>}
              <div style={{ display: "flex", color: palette.muted, fontSize: 20 }}>빵원 {row.bbangwon}일</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 24, color: palette.muted, fontSize: 22, flexShrink: 0 }}>BOOMDDA.</div>
    </div>,
    {
      width: 900, height,
      fonts: [{ name: "Pretendard", data: font, weight: 700 }],
      headers: { "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="boomdda-season-${month}.png"` },
    },
  );
}
