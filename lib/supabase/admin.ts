import "server-only";
import { createClient } from "@supabase/supabase-js";

// Secret key bypasses RLS: server code only (webhooks, screenshot parsing).
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
