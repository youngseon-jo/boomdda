import "server-only";
import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPushEndpoint, type Notice } from "./notify";
import { sendAndroidNotices } from "./android-push";
import { unreadLineCounts } from "./notifications";

/** Only Vercel Cron knows CRON_SECRET; it sends it as a Bearer token. */
export function isCron(request: Request) {
  if (!process.env.CRON_SECRET) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Keeps a copy in each user's notification list (90 days); a failed copy must not stop the push. */
export async function storeNotices(admin: SupabaseClient, kind: "rank" | "close", notices: Map<string, Notice>, groupId: string | null = null) {
  await admin.from("notifications").delete().lt("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString());
  if (!notices.size) return;
  const rows = [...notices].map(([user_id, n]) => ({ user_id, kind, group_id: groupId, title: n.title, body: n.body, url: n.url }));
  const { error } = await admin.from("notifications").insert(rows);
  if (error) console.error("notifications insert", error.message);
}

/** Sends each user's notice to every device they subscribed; drops devices the push service says are gone. */
export async function sendNotices(admin: SupabaseClient, notices: Map<string, Notice>) {
  if (notices.size) {
    const { data } = await admin.from("notifications").select("id, user_id, kind, group_id, entry_id, day")
      .in("user_id", [...notices.keys()]).is("read_at", null);
    const counts = unreadLineCounts(data ?? []);
    for (const [user, notice] of notices) notices.set(user, { ...notice, badge: counts.get(user) ?? 0 });
  }
  const [web, android] = await Promise.allSettled([
    sendWebNotices(admin, notices),
    sendAndroidNotices(admin, notices),
  ]);
  if (web.status === "rejected") throw web.reason;
  if (android.status === "rejected") throw android.reason;
  return { sent: web.value.sent + android.value.sent, gone: web.value.gone + android.value.gone };
}

async function sendWebNotices(admin: SupabaseClient, notices: Map<string, Notice>) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!notices.size || !publicKey || !privateKey) return { sent: 0, gone: 0 };
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:admin@example.com",
    publicKey,
    privateKey,
  );
  const { data: subs, error } = await admin
    .from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", [...notices.keys()]);
  if (error) throw error;
  const gone: string[] = [];
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    if (!isPushEndpoint(s.endpoint)) return void gone.push(s.id);
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(notices.get(s.user_id)),
        { TTL: 60 * 60 * 6 },
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) gone.push(s.id);
      else console.error("push failed", status);
    }
  }));
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return { sent, gone: gone.length };
}
