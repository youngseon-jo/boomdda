"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { session } from "@/lib/data";
import { isDate } from "@/lib/ledger";
import { EMOJI_BUCKET, EMOJI_MAX_BYTES, emojiImageType, emojiPath, groupEmojiName, isUuid, unicodeReaction } from "@/lib/group-reactions";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushReactionLater } from "@/lib/live-push";

export async function uploadGroupEmoji(groupId: string, form: FormData) {
  const { group, userId } = await session();
  if (groupId !== group.id) return "그룹이 바뀌었어요. 다시 시도해 주세요.";
  const file = form.get("image");
  if (!(file instanceof File) || !file.size) return "PNG 또는 GIF 파일을 골라 주세요.";
  if (file.size > EMOJI_MAX_BYTES) return "256KB 이하인 파일을 골라 주세요.";
  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = emojiImageType(bytes);
  if (!extension) return "가로와 세로가 각각 512픽셀 이하인 PNG 또는 GIF 파일을 골라 주세요.";

  const admin = createAdminClient();
  const eid = randomUUID();
  const path = emojiPath(groupId, eid, extension);
  const bucket = admin.storage.from(EMOJI_BUCKET);
  const upload = await bucket.upload(path, bytes, { contentType: `image/${extension}`, cacheControl: "0" });
  if (upload.error) return "이모티콘 파일을 올리지 못했어요. 잠시 후 다시 시도해 주세요.";
  let message = "이모티콘을 등록하지 못했어요.";
  // The database's unique index also resolves collisions between simultaneous uploads.
  for (let number = 1; number <= 51; number++) {
    const label = groupEmojiName(number);
    const { error } = await admin.rpc("register_group_emoji", { gid: groupId, eid, actor: userId, label, extension });
    if (!error) {
      revalidatePath("/", "layout");
      return null;
    }
    if (error.code === "23505") continue;
    if (error.code === "P0001") message = "그룹마다 이모티콘은 50개까지 등록할 수 있어요.";
    break;
  }
  const cleanup = await bucket.remove([path]);
  if (cleanup.error) console.error("Group emoji upload cleanup failed", path, cleanup.error.message);
  return message;
}

export async function deleteGroupEmoji(groupId: string, id: string) {
  const { supabase, group } = await session();
  if (groupId !== group.id || !isUuid(id)) return "이모티콘을 삭제할 수 없어요.";
  const { data: ext, error } = await supabase.rpc("remove_group_emoji", { gid: groupId, eid: id });
  if (error || !ext) return "이모티콘을 삭제할 수 없어요.";
  const path = emojiPath(groupId, id, ext);
  const cleanup = await createAdminClient().storage.from(EMOJI_BUCKET).remove([path]);
  if (cleanup.error) console.error("Group emoji deletion cleanup failed", path, cleanup.error.message);
  revalidatePath("/", "layout");
  return null;
}

export async function changeDayReaction(groupId: string, target: string, day: string, value: string, enabled: boolean) {
  const { supabase, group, userId } = await session();
  if (group.id !== groupId || !isUuid(target) || !isDate(day) || typeof enabled !== "boolean") return "이 카드에 반응할 수 없어요.";
  const customId = value.startsWith("custom:") ? value.slice(7) : null;
  if (customId !== null && !isUuid(customId)) return "등록된 이모티콘을 골라 주세요.";
  const reaction = customId ? value : unicodeReaction(value);
  if (!reaction) return "이모티콘을 하나만 입력해 주세요.";
  const { error } = await supabase.rpc("set_day_reaction", {
    gid: groupId, target, on_day: day, reaction, custom_id: customId, enabled,
  });
  if (error) return "반응을 저장하지 못했어요. 카드와 이모티콘이 아직 있는지 확인해 주세요.";
  if (enabled && target !== userId) pushReactionLater(userId, groupId, { day, owner: target }, reaction);
  revalidatePath("/");
  return null;
}

export async function changeEntryReaction(groupId: string, entryId: number, value: string, enabled: boolean) {
  const { supabase, group, userId } = await session();
  if (group.id !== groupId || !Number.isSafeInteger(entryId) || entryId < 1 || typeof enabled !== "boolean") {
    return "이 지출에 반응할 수 없어요.";
  }
  const customId = value.startsWith("custom:") ? value.slice(7) : null;
  if (customId === null ? value !== "👍" && value !== "👎" : !isUuid(customId)) {
    return "등록된 이모티콘을 골라 주세요.";
  }
  const { error } = await supabase.rpc("set_entry_reaction", {
    gid: groupId, target_entry: entryId, reaction: value, custom_id: customId, enabled,
  });
  if (error) return "반응을 저장하지 못했어요. 지출과 이모티콘이 아직 있는지 확인해 주세요.";
  if (enabled) pushReactionLater(userId, groupId, { entryId }, value);
  revalidatePath("/");
  return null;
}
