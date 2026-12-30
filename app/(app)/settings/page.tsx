import Link from "next/link";
import { GroupEmojiEditor } from "@/components/group-emoji-editor";
import { Avatar, BotFace } from "@/components/avatar";
import { ImageSetting } from "@/components/image-setting";
import { ProfileColorSetting } from "@/components/profile-color-setting";
import { applyProfileEverywhere, saveAvatarUrl, saveNickname, setBotImage, signOut } from "../actions";
import { InstallApp } from "@/components/install-app";
import { PushToggle } from "@/components/push-toggle";
import { removeMerchantAlias, saveMerchantAlias } from "../actions";
import { createGroup, regenerateInvite, renameGroup, selectGroup } from "../actions";
import { LeaveGroupConfirmation } from "@/components/leave-group-confirmation";
import { CopyButton } from "@/components/copy-button";
import { Flash } from "@/components/flash";
import { headers } from "next/headers";
import { session } from "@/lib/data";
import { isProfileColor } from "@/lib/profile-colors";
import { limeButton } from "@/lib/button-styles";

const panel = "overflow-hidden rounded-[14px] border border-line bg-card";
const row = "flex min-h-[46px] items-center justify-between gap-3 border-t border-line px-3 py-2 first:border-t-0";

const DONE: Record<string, string> = {
  rename: "그룹 이름을 저장했어요.",
  create: "새 그룹을 만들었어요. 지금 이 그룹을 보고 있어요.",
  select: "그룹을 바꿨어요.",
  leave: "그룹에서 나왔어요.",
  invite: "새 초대 링크를 만들었어요.",
  profile: "이 그룹의 닉네임을 저장했어요.",
  everywhere: "모든 그룹에 같은 프로필을 적용했어요.",
};

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { done } = await searchParams;
  const s = await session();
  const [mine, { count: trash }, { data: memberRows }, aliases, groupEmojis, { data: base }] = await Promise.all([
    s.supabase.from("group_members").select("nickname, avatar_url, profile_color").eq("group_id", s.group.id).eq("user_id", s.userId).maybeSingle(),
    s.supabase.from("entries").select("id", { count: "exact", head: true }).eq("user_id", s.userId).not("trashed_at", "is", null).or("installment_no.is.null,installment_no.eq.1"),
    s.supabase.from("group_members").select("user_id, nickname, avatar_url").eq("group_id", s.group.id),
    s.supabase.from("merchant_aliases").select("raw_merchant, name").eq("user_id", s.userId).order("raw_merchant"),
    s.supabase.from("group_emojis").select("id, name, uploader").eq("group_id", s.group.id).order("name"),
    s.supabase.from("profiles").select("nickname").eq("id", s.userId).maybeSingle(),
  ]);
  // 사진이 null이면 이 그룹에서 사진을 비워 둔 상태다.
  const profile = { nickname: mine.data?.nickname ?? base?.nickname ?? "", avatar_url: mine.data?.avatar_url ?? null };
  const nickname = profile.nickname;
  const isCreator = s.group.created_by === s.userId;
  const members = (memberRows ?? []) as { user_id: string; nickname: string; avatar_url: string | null }[];
  const h = await headers();
  const nativeCardAlerts = h.get("user-agent")?.includes("BoomddaAndroid/2");
  const nativePush = h.get("user-agent")?.includes("BoomddaNativePush/1") && Boolean(process.env.FCM_SERVICE_ACCOUNT_JSON);
  const inviteUrl = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}/join/${s.group.invite_code}`;
  const groupField = <input type="hidden" name="group_id" value={s.group.id} />;
  const doneBack = (key: keyof typeof DONE) => <input type="hidden" name="back" value={`/settings?done=${key}`} />;

  return (
    <main className="-mx-[18px] min-h-dvh px-[clamp(16px,5vw,32px)] pt-3 pb-6 text-ink">
      <h1 className="mb-3.5 text-[19px] font-black">설정</h1>
      <Flash text={typeof done === "string" ? DONE[done] ?? null : null} />

      <section aria-label="프로필" className={`${panel} grid grid-cols-[minmax(0,1fr)] gap-2 p-3.5`}>
        <p className="text-xs font-semibold text-muted">‘{s.group.name}’에서 보이는 내 프로필 <span className="font-normal">· 그룹마다 따로 정할 수 있어요</span></p>
        <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-3">
        <ImageSetting
          key={s.group.id}
          compact
          canReset
          resetLabel="사진 삭제"
          bucket="avatars"
          folder={s.userId}
          current={profile.avatar_url}
          fallback={<Avatar url={null} seed={s.userId} size={56} />}
          save={async (url) => {
            "use server";
            await saveAvatarUrl(url, s.group.id);
          }}
          label="프로필 사진 변경"
        />
        <form action={saveNickname} className="grid min-w-0 gap-1">
          {groupField}
          <label htmlFor="nickname" className="text-[11px] font-semibold text-muted">닉네임</label>
          <div className="flex min-w-0 gap-1.5">
            <input id="nickname" name="nickname" defaultValue={nickname} maxLength={20} required className="min-w-0 flex-1 rounded-[9px] border border-line bg-[#f6f8fb] px-2.5" />
            <button className={limeButton}>저장</button>
          </div>
          <p className="text-[11px] text-muted">사진을 눌러 프로필 이미지를 바꿀 수 있어요.</p>
        </form>
        </div>
        <ProfileColorSetting key={`${s.userId}-${s.group.id}`} name={nickname} avatarUrl={profile.avatar_url} userId={s.userId} groupId={s.group.id}
          canSave={!mine.error && !!mine.data}
          savedColor={isProfileColor(mine.data?.profile_color) ? mine.data.profile_color : null} />
        {s.groups.length > 1 && (
          <form action={applyProfileEverywhere} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            {groupField}
            <p className="min-w-0 flex-1 text-xs text-muted">이 프로필을 내 다른 그룹에도 똑같이 쓸 수 있어요.</p>
            <button className="min-h-10 shrink-0 rounded-[10px] border border-line px-3 text-sm font-bold">모든 그룹에 쓰기</button>
          </form>
        )}
      </section>

      <h2 className="mx-1 mt-5 mb-1.5 text-[11px] font-bold text-muted">기록</h2>
      <div className={panel}>
        {nativeCardAlerts || nativePush ? (
          <div className="flex items-center justify-between gap-3 border-b border-line p-3">
            <div className="min-w-0">
              <p className="font-semibold">붐따 알림</p>
              <p className="text-xs text-muted">
                {nativePush
                  ? "밤 9시 마감 알림과 아침 9시 순위 변동을 알려 줘요."
                  : "마감·순위 알림은 안드로이드 앱에서 준비 중이에요. 결제 알림을 가져오려면 아래 카드 알림 자동 기록에서 연결해 주세요."}
              </p>
            </div>
            {nativePush && (
              <a className="flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-line px-3 text-sm font-bold whitespace-nowrap"
                href={`/settings/native-push?user=${s.userId}`}>앱 알림 설정</a>
            )}
          </div>
        ) : <PushToggle className="border-b border-line p-3" />}
        <details className="p-3">
          <summary className="cursor-pointer font-semibold">항목 이름 기억</summary>
          <p className="my-2 text-xs text-muted">예를 들어 스타벅스코리아를 입력하면 커피를 제안해요.</p>
          {aliases.error && <p role="alert">기억한 이름을 불러오지 못했어요.</p>}
          <ul className="grid gap-1">
            {(aliases.data ?? []).map((alias) => (
              <li key={alias.raw_merchant} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-all">{alias.raw_merchant} → {alias.name}</span>
                <form action={removeMerchantAlias}>
                  <input type="hidden" name="raw_merchant" value={alias.raw_merchant} />
                  <button aria-label={`${alias.raw_merchant} 기억 삭제`} className="min-h-11 px-2 text-red">삭제</button>
                </form>
              </li>
            ))}
          </ul>
          <form action={saveMerchantAlias} className="mt-2 grid gap-2 text-sm">
            <label className="grid gap-1">원래 이름
              <input name="raw_merchant" maxLength={50} required className="rounded-[9px] border border-line p-2" />
            </label>
            <label className="grid gap-1">기억할 이름
              <input name="name" maxLength={50} required className="rounded-[9px] border border-line p-2" />
            </label>
            <button className="min-h-11 rounded-[9px] border border-line font-bold">기억하기</button>
          </form>
        </details>
        <Link href="/me" className={row}>내 기록 <span className="text-xs text-muted">›</span></Link>
        <Link href="/trash" className={row}>휴지통 <span className="text-xs text-muted">{trash ?? 0}건 · 30일 보관 ›</span></Link>
      </div>

      <h2 className="mx-1 mt-5 mb-1.5 text-[11px] font-bold text-muted">지금 보는 그룹</h2>
      <div className={panel}>
        {isCreator ? (
          <form action={renameGroup} className={`${row} gap-2`}>
            {groupField}{doneBack("rename")}
            <input name="name" defaultValue={s.group.name} required maxLength={30} aria-label="그룹 이름" className="min-w-0 flex-1 rounded-[9px] border border-line bg-soft px-2.5 py-2" />
            <button className="min-h-10 shrink-0 rounded-[10px] border border-line px-3 text-sm font-bold">이름 저장</button>
          </form>
        ) : (
          <div className={row}><strong className="font-semibold">{s.group.name}</strong></div>
        )}
        <div className="border-t border-line px-3 py-2">
          <strong className="font-semibold">멤버 {members.length}명</strong>
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1.5">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-1.5 text-sm">
                <Avatar url={m.avatar_url} seed={m.user_id} size={24} />
                {m.nickname}{m.user_id === s.group.created_by && <small className="text-[10px] text-muted">만든 사람</small>}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 border-t border-line px-3 py-2.5">
          <strong className="font-semibold">친구 초대 링크</strong>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-soft px-2 py-2 text-xs">{inviteUrl}</code>
            <CopyButton text={inviteUrl} label="링크 보내기" shareTitle={`붐따 '${s.group.name}'에 초대해요`} />
          </div>
          <p className="text-xs text-muted">링크를 받은 친구는 카카오 로그인 후 바로 참여해요. 참여하면 서로의 지출이 보여요.</p>
          {isCreator && (
            <form action={regenerateInvite}>
              {groupField}{doneBack("invite")}
              <button className="text-xs font-bold text-muted underline">링크 새로 만들기 (예전 링크는 더 이상 안 돼요)</button>
            </form>
          )}
        </div>
        {groupEmojis.error ? <p role="status" className="border-t border-line px-3 py-3 text-sm">그룹 이모티콘을 불러오지 못했어요.</p> : (
          <GroupEmojiEditor key={s.group.id} groupId={s.group.id} userId={s.userId} isCreator={isCreator} emojis={groupEmojis.data} />
        )}
        <div className="border-t border-line px-3 py-2">
          <strong className="font-semibold">잔소리봇 이미지</strong>
          {isCreator ? (
            <ImageSetting
              bucket="bot-images"
              folder={s.group.id}
              current={s.group.bot_image_url}
              fallback={<BotFace url={null} size={56} />}
              save={setBotImage.bind(null, s.group.id)}
              notice="모임 멤버 모두에게 똑같이 보여요."
              label="사진 고르기"
              canReset
            />
          ) : (
            <div className="flex items-center gap-3 py-2">
              <BotFace url={s.group.bot_image_url} size={56} />
              <p className="text-xs text-muted">모임을 만든 사람만 바꿀 수 있어요.</p>
            </div>
          )}
        </div>
        <div className={row}>
          <LeaveGroupConfirmation key={s.group.id} groupId={s.group.id} name={s.group.name}
            lastMember={members.length === 1} transfersOwnership={isCreator && members.length > 1} />
          <small className="text-[11px] text-muted">{isCreator && members.length > 1 ? "만든 사람 권한은 다음 멤버에게 넘어가요" : members.length <= 1 ? "혼자라 그룹이 사라져요" : ""}</small>
        </div>
      </div>

      <h2 id="my-groups" className="mx-1 mt-5 mb-1.5 scroll-mt-4 text-[11px] font-bold text-muted">내 그룹 · 새 그룹 만들기</h2>
      <div className={panel}>
        {s.groups.map((g) => (
          <form key={g.id} action={selectGroup} className={row}>
            <input type="hidden" name="group_id" value={g.id} />{doneBack("select")}
            <span className="min-w-0 truncate">{g.name}</span>
            {g.id === s.group.id
              ? <span className="text-xs font-bold text-green">보는 중</span>
              : <button className="min-h-9 rounded-[10px] border border-line px-3 text-sm font-bold">이 그룹 보기</button>}
          </form>
        ))}
        <form action={createGroup} className={`${row} gap-2`}>
          {doneBack("create")}
          <input name="name" required maxLength={30} placeholder="새 그룹 이름 (예: 회사 동기)" aria-label="새 그룹 이름" className="min-w-0 flex-1 rounded-[9px] border border-line bg-soft px-2.5 py-2" />
          <button className="min-h-10 shrink-0 rounded-[10px] border border-lime-line bg-lime px-3 text-sm font-extrabold">만들기</button>
        </form>
      </div>
      <p className="mx-1 mt-1.5 text-[11px] text-muted">내 지출은 내가 속한 모든 그룹에 똑같이 보여요. 순위는 그룹마다 따로예요.</p>

      <InstallApp className={`${panel} mt-5 px-3 py-2.5`} />

      <h2 className="mx-1 mt-5 mb-1.5 text-[11px] font-bold text-muted">계정</h2>
      <form action={signOut} className={panel}>
        <button className={`${row} w-full text-left text-red`}>로그아웃</button>
        <Link href="/settings/delete-account" className={`${row} text-sm text-muted`}>탈퇴하기 <span className="text-xs">›</span></Link>
      </form>
      <p className="mt-3 text-center text-[11px] text-muted">BOOMDDA. · 돈 아끼자. 안 아끼는 사람 붐따.</p>
    </main>
  );
}
