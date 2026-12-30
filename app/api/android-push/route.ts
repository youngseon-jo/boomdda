import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (request.headers.get("content-type") !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || !/^[A-Za-z0-9_:\-]{20,2048}$/.test(typeof body.token === "string" ? body.token : "") ||
      typeof body.enabled !== "boolean" || body.user !== user.id) {
    return new Response(null, { status: 400 });
  }
  const devices = createAdminClient().from("android_push_devices");
  const { error } = body.enabled
    ? await devices.upsert({ token: body.token, user_id: user.id })
    : await devices.delete().eq("token", body.token).eq("user_id", user.id);
  return new Response(null, { status: error ? 503 : 204 });
}
