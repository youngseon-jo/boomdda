"use server";

import { redirect } from "next/navigation";
import { loadMonth } from "@/lib/data";
import { todayKst } from "@/lib/ledger";
import { seasonResult } from "@/lib/season";
import { sendNotices } from "@/lib/push-send";
import { createAdminClient } from "@/lib/supabase/admin";

export async function remindSeasonMember(month: string, target: string) {
  const today = todayKst();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7)) redirect("/season");
  const data = await loadMonth(`${month}-01`);
  const live = month === today.slice(0, 7);
  const result = seasonResult(data.members, data.entries, data.groupCloses, month, live ? today : undefined);
  const href = live ? "/season?live=1" : `/season?month=${month}`;
  const person = result.unfinished.find((member) => member.userId === target);
  if (target === data.userId || !person) {
    redirect(`${href}&reminder=unavailable`);
  }

  const admin = createAdminClient();
  const sender = data.members.find((member) => member.userId === data.userId)?.nickname ?? "그룹 친구";
  const notice = {
    title: `${Number(month.slice(5))}월 가계부 마감 부탁해요`,
    body: `${sender}님이 ${data.group.name} ${live ? "미마감 날짜 확인을" : "시즌 마감을"} 요청했어요.`.slice(0, 500),
    url: `/?date=${person.missingDates[0]}`,
  };
  const { error } = await admin.from("notifications").insert({
    ...notice, user_id: target, group_id: data.group.id, actor_id: data.userId,
    kind: "close", day: today, value: `season-reminder:${month}`,
  });
  if (error?.code === "23505") redirect(`${href}&reminder=already`);
  if (error) redirect(`${href}&reminder=failed`);

  const delivery = await sendNotices(admin, new Map([[target, { ...notice, androidSystemDisplay: true }]])).catch(() => null);
  redirect(`${href}&reminder=${delivery?.sent ? "sent" : "inbox"}`);
}
