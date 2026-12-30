import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayKst } from "@/lib/ledger";
import { fixedDueNotice, reminderNotice, reminderTargets } from "@/lib/notify";
import { loadDueFixed } from "@/lib/fixed-due";
import { isCron, sendNotices, storeNotices } from "@/lib/push-send";

// 21:00 KST: save reminders for members who have not closed today, then nag about overdue fixed costs.
export async function GET(request: Request) {
  if (!isCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const [members, closes] = await Promise.all([
    admin.from("group_members").select("user_id"),
    admin.from("day_closes").select("user_id").eq("date", todayKst()),
  ]);
  if (members.error || closes.error) return NextResponse.json({ error: "db" }, { status: 500 });
  const targets = reminderTargets(members.data.map((member) => member.user_id), closes.data.map((close) => close.user_id));
  const notices = new Map(targets.map((id) => [id, reminderNotice]));
  await storeNotices(admin, "close", notices);
  const result = await sendNotices(admin, notices);
  const due = await loadDueFixed(admin).catch(() => null);
  if (!due) return NextResponse.json({ ...result, fixed: "db" });
  const fixed = await sendNotices(admin, new Map([...due].map(([user, items]) => [user, fixedDueNotice(items.map(({ name }) => name))])));
  return NextResponse.json({ ...result, fixed });
}
