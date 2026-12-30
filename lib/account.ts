// 탈퇴: 그룹을 먼저 정리하고(관리자 넘기기) 사진을 지운 뒤 로그인 계정을 지운다.
// groups.created_by가 on delete cascade라서, 넘기기 전에 계정을 지우면 친구들 그룹이 통째로 사라진다.
import type { SupabaseClient } from "@supabase/supabase-js";

/** `me` = 탈퇴하는 사람으로 로그인한 클라이언트, `admin` = 비밀 키 클라이언트(서버 전용). */
export async function deleteAccount(me: SupabaseClient, admin: SupabaseClient, userId: string) {
  const { data: memberships, error } = await me.from("group_members").select("group_id").eq("user_id", userId);
  if (error) throw error;
  for (const { group_id } of memberships ?? []) {
    // 친구가 있으면 다음 멤버에게 넘기고, 나 혼자면 그룹을 지운다.
    const { error: leaveError } = await me.rpc("leave_group", { gid: group_id });
    if (leaveError) throw leaveError;
  }

  // 안전장치: 아직 내가 만든 그룹이 남아 있으면 계정을 지우지 않는다(친구 그룹이 같이 지워짐).
  const { data: owned, error: ownedError } = await admin.from("groups").select("id").eq("created_by", userId).limit(1);
  if (ownedError) throw ownedError;
  if (owned?.length) throw new Error("그룹 정리가 끝나지 않아 탈퇴를 멈췄어요.");

  // shortcut: 혼자 쓰던 그룹의 잔소리봇 사진(bot-images)은 남는다. 공개 출시 전 정리 작업에 넣을 것.
  const { data: files, error: listError } = await admin.storage.from("avatars").list(userId, { limit: 1000 });
  if (listError) throw listError;
  if (files?.length) {
    const { error: removeError } = await admin.storage.from("avatars").remove(files.map((f) => `${userId}/${f.name}`));
    if (removeError) throw removeError;
  }

  // 기록·휴지통·수신함·알림 구독·순위·반응은 auth.users에 cascade로 묶여 함께 지워진다.
  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) throw deleteError;
}
