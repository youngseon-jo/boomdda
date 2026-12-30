import { loadMonth } from "@/lib/data";
import { todayKst } from "@/lib/ledger";
import { lastMonth, previewSeason, seasonMonth, seasonResult } from "@/lib/season";
import { seasonImage } from "@/lib/season-image";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const today = todayKst();
  const live = params.get("live") === "1";
  const month = live ? today.slice(0, 7) : seasonMonth(params.get("month"), lastMonth(today));
  const data = await loadMonth(`${month}-01`);
  if (params.get("group") !== data.group.id) return new Response(null, { status: 403 });
  const preview = process.env.NODE_ENV === "development" && params.get("preview") === "1";
  return seasonImage({
    month, live,
    groupName: preview ? "예시 그룹 · 미리보기" : data.group.name,
    season: preview ? previewSeason(month) : seasonResult(data.members, data.entries, data.groupCloses, month, live ? today : undefined),
    amounts: params.get("amounts") === "1",
  });
}
