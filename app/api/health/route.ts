import { createAdminClient } from "@/lib/supabase/admin";

// Dev-only check that both Supabase keys in .env.local work. Never returns key values.
export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return new Response(null, { status: 404 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" },
  })
    .then((r) => (r.ok ? "ok" : `fail (${r.status})`))
    .catch(() => "fail (network)");

  const { error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1 });
  const secret = error ? `fail (${error.status ?? error.message})` : "ok";

  const raw = process.env.SUPABASE_SECRET_KEY ?? "";
  // Shape only, never the value: helps spot wrong/placeholder keys.
  const secretShape = !raw
    ? "empty"
    : /\s|["']/.test(raw)
      ? "has spaces or quotes"
      : raw.startsWith("sb_secret_")
        ? "sb_secret_"
        : raw.startsWith("sb_publishable_")
          ? "publishable key in secret slot"
          : raw.startsWith("eyJ")
            ? "legacy JWT"
            : "unknown format";

  return Response.json({ publishable, secret, secretShape });
}
