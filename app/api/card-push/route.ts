import { createHash } from "node:crypto";
import { todayKst } from "@/lib/ledger";
import { parseBankWithdrawal, parseOverseasApproval, parsePushPurchase } from "@/lib/push-ledger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { checkOvertakesLater } from "@/lib/live-push";

const reply = (status: string, code = 200) => Response.json({ status }, { status: code });

export async function POST(request: Request) {
  // Only the Android app's own session can send (the Automate bearer token was retired).
  const linkedUser = request.headers.get("x-boomdda-card-user");
  if (!linkedUser) return reply("unauthorized", 401);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== linkedUser) return reply("unauthorized", 401);
  const { data: row, error: tokenError } = await supabase.from("webhook_tokens").select("token").eq("user_id", user.id).maybeSingle();
  if (tokenError) return reply("unavailable", 503);
  const token = row?.token;
  if (!token) return reply("unauthorized", 401);
  if (!request.body) return reply("invalid_payload", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8_192) {
        await reader.cancel();
        return reply("invalid_payload", 413);
      }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body.package !== "string" || !/^[a-z0-9_.]{3,160}$/i.test(body.package) ||
        typeof body.text !== "string" || !body.text.trim() || body.text.length > 2_000) return reply("invalid_payload", 400);
    let postedAt: Date | null = null;
    if (body.postedAt !== undefined && body.postedAt !== null && body.postedAt !== "") {
      const value = body.postedAt;
      if (typeof value === "number" && Number.isSafeInteger(value)) postedAt = new Date(value);
      if (typeof value === "string" && /^\d{13}$/.test(value)) postedAt = new Date(Number(value));
      if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) postedAt = new Date(value);
      if (!postedAt || !Number.isFinite(postedAt.getTime()) || postedAt.getUTCFullYear() < 2000 ||
          postedAt.getTime() > Date.now() + 600_000) return reply("invalid_timestamp", 400);
    }
    const hash = createHash("sha256").update(body.text).digest("hex");
    const withdrawal = parseBankWithdrawal(body.text);
    if (withdrawal) {
      const { data, error } = await createAdminClient().rpc("receive_bank_withdrawal", {
        p_token: token, p_package: body.package, p_posted_at: postedAt?.toISOString() ?? null,
        p_hash: hash, p_merchant: withdrawal.merchant, p_amount: withdrawal.amount,
      });
      if (error) return reply("unavailable", 503);
      return reply(data, data === "unauthorized" ? 401 : 200);
    }
    const overseas = parseOverseasApproval(body.text);
    if (overseas) {
      const { data, error } = await createAdminClient().rpc("receive_overseas_approval", {
        p_token: token, p_package: body.package, p_posted_at: postedAt?.toISOString() ?? null,
        p_hash: hash, p_label: overseas.label,
      });
      if (error) return reply("unavailable", 503);
      return reply(data, data === "unauthorized" ? 401 : 200);
    }
    const purchase = parsePushPurchase(body.text);
    if (!purchase) return reply("unsupported_alert", 422);
    const { data, error } = await createAdminClient().rpc("receive_card_push", {
      p_token: token,
      p_package: body.package,
      p_posted_at: postedAt?.toISOString() ?? null,
      p_text: body.text,
      p_hash: hash,
      p_date: todayKst(postedAt ?? new Date()),
      p_merchant: purchase.merchant,
      p_amount: purchase.amount,
      p_cancel: purchase.cancel,
    });
    if (error) return reply("unavailable", 503);
    if (data === "unauthorized") return reply(data, 401);
    if (data !== "duplicate") checkOvertakesLater();
    return reply(data);
  } catch {
    return reply("invalid_payload", 400);
  }
}
