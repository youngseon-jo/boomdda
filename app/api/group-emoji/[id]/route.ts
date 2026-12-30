import { EMOJI_BUCKET, emojiPath, isUuid } from "@/lib/group-reactions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const missing = () => new Response(null, { status: 404, headers });

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return missing();
  const supabase = await createClient();
  const { data: emoji } = await supabase.from("group_emojis").select("group_id, ext").eq("id", id).maybeSingle();
  if (!emoji) return missing();
  const { data: file } = await createAdminClient().storage.from(EMOJI_BUCKET).download(emojiPath(emoji.group_id, id, emoji.ext));
  if (!file) return missing();
  return new Response(file, { headers: { ...headers, "Content-Type": `image/${emoji.ext}` } });
}
