import "server-only";
import { sign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Notice } from "./notify";

const tokenUrl = "https://oauth2.googleapis.com/token";

export function androidPushConfigured() {
  return Boolean(process.env.FCM_SERVICE_ACCOUNT_JSON);
}

async function firebaseAuth() {
  const { project_id, client_email, private_key } = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON!);
  if (!/^[a-z0-9-]+$/.test(project_id) || !client_email || !private_key) throw new Error("Invalid Firebase service account");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = encode({ iss: client_email, aud: tokenUrl, iat: now, exp: now + 600,
    scope: "https://www.googleapis.com/auth/firebase.messaging" });
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), private_key).toString("base64url");
  const response = await fetch(tokenUrl, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Firebase authentication failed (${response.status})`);
  const { access_token } = await response.json();
  return { project_id, access_token };
}

export async function sendAndroidNotices(admin: SupabaseClient, notices: Map<string, Notice>) {
  if (!androidPushConfigured() || !notices.size) return { sent: 0, gone: 0 };
  const { data, error } = await admin.from("android_push_devices").select("token,user_id").in("user_id", [...notices.keys()]);
  if (error) throw error;
  if (!data?.length) return { sent: 0, gone: 0 };
  const { project_id, access_token } = await firebaseAuth();
  const results = await Promise.allSettled(data.map(async ({ token, user_id }) => {
    const notice = notices.get(user_id)!;
    const notification = notice.androidSystemDisplay ? {
      title: "가계부 마감 부탁해요",
      body: "붐따 알림함에서 마감 요청을 확인해 주세요.",
      channel_id: "boomdda-reminders",
      notification_count: notice.badge ?? 0,
    } : undefined;
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${project_id}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: {
        token,
        data: {
          title: notice.title, body: notice.body, user: user_id, badge: String(notice.badge ?? 0),
          ...(notification && { open_boomdda_inbox: "1" }),
        },
        android: { priority: "high", ttl: "21600s", notification },
      } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return "sent";
    const detail = await response.json().catch(() => null);
    if (detail?.error?.details?.some((d: { errorCode?: string }) => d.errorCode === "UNREGISTERED")) {
      const { error: deleteError } = await admin.from("android_push_devices").delete().eq("token", token).eq("user_id", user_id);
      if (deleteError) throw deleteError;
      return "gone";
    }
    throw new Error(`Firebase send failed (${response.status})`);
  }));
  if (results.some((result) => result.status === "rejected")) console.error("Android push delivery failed for some devices");
  return {
    sent: results.filter((r) => r.status === "fulfilled" && r.value === "sent").length,
    gone: results.filter((r) => r.status === "fulfilled" && r.value === "gone").length,
  };
}
