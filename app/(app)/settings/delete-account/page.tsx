import Link from "next/link";
import { DeleteAccountConfirmation } from "@/components/delete-account-confirmation";

/** 탈퇴 안내. 버튼을 누르면 확인창에서 한 번 더 확인한다. */
export default async function DeleteAccountPage({ searchParams }: PageProps<"/settings/delete-account">) {
  const { error } = await searchParams;
  return (
    <main className="px-4 pt-6 pb-28">
      <Link href="/settings" className="text-sm font-bold text-muted underline">← 설정</Link>
      <h1 className="mt-4 text-xl font-black">탈퇴하기</h1>
      <div className="mt-3 grid gap-2 rounded-[13px] border border-line bg-card p-4 text-sm leading-relaxed">
        <p>내 가계부, 휴지통, 수신함, 프로필 사진, 알림 설정이 <strong>모두 지워지고 되돌릴 수 없어요.</strong></p>
        <p>다른 멤버가 있는 그룹은 그대로 남아요. 내가 만든 그룹은 다음 멤버에게 넘어가요. 나 혼자인 그룹은 지워져요.</p>
        <p className="text-muted">다시 카카오로 시작하면 새 계정으로 가입돼요.</p>
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red/10 px-3 py-2 text-sm text-red">
          탈퇴하지 못했어요. 잠시 뒤 다시 해 주세요.
        </p>
      )}
      <div className="mt-4">
        <DeleteAccountConfirmation />
      </div>
    </main>
  );
}
