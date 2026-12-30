import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// 앱 아이콘: 짙은 녹색 바탕에 라임색 B. (public/app-icon.png). 안드로이드 둥근 틀에 잘려도 글자가 보이게 여백을 둔 그림이다.
// app/icon.tsx, app/apple-icon.tsx가 쓴다.
export async function appIcon(size: number) {
  const png = await readFile(join(process.cwd(), "public/app-icon.png"));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#243f25" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> only */}
        <img src={`data:image/png;base64,${png.toString("base64")}`} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
