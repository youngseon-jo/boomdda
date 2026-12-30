import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthRange, todayKst } from "@/lib/ledger";
import { rankChanges } from "@/lib/notify";
import { isCron, sendNotices, storeNotices } from "@/lib/push-send";

// 09:00 KST: tell members whose group rank moved since yesterday's snapshot.
export async function GET(request: Request) {
  if (!isCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const today = todayKst();
  const { from } = monthRange(today);
  const [totals, snaps] = await Promise.all([
    admin.rpc("cron_group_totals", { from_date: from, to_date: today }),
    admin.from("rank_snapshots").select("group_id, user_id, month, rank"),
  ]);
  if (totals.error || snaps.error) return NextResponse.json({ error: "db" }, { status: 500 });
  const { next, notices } = rankChanges(totals.data, snaps.data, from);
  // Save first: a failed send must not re-announce the same move tomorrow.
  if (next.length) {
    const { error } = await admin.from("rank_snapshots").upsert(next, { onConflict: "group_id,user_id" });
    if (error) return NextResponse.json({ error: "db" }, { status: 500 });
  }
  await storeNotices(admin, "rank", notices);
  return NextResponse.json(await sendNotices(admin, notices));
}
