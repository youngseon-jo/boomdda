import { KakaoButton } from "./kakao-button";
import { InstallGuide } from "@/components/install-app";
import { safePath } from "@/lib/ledger";

// Reads ?error= per request.
export const instant = false;

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, deleted, next } = await searchParams;
  const back = safePath(next, "") || undefined;

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-3xl font-black tracking-tight">BOOMDDA.</h1>
        <p className="mt-1 text-sm text-neutral-500">붐따</p>
        <p className="mt-3">돈 아끼자. 안 아끼는 사람 붐따.</p>
      </div>
      {deleted && <p role="status" className="rounded-lg bg-soft px-3 py-2 text-sm">탈퇴했어요. 그동안 고마웠어요.</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          로그인에 실패했어요. 다시 시도해 주세요.
        </p>
      )}
      {back === "/link/nuga" && <p role="status" className="rounded-lg bg-soft px-3 py-2 text-sm">로그인하면 누가먹었어에서 하던 화면으로 이어져요.</p>}
      <KakaoButton next={back} />
      <InstallGuide className="min-h-11 self-center text-sm font-bold text-green underline underline-offset-4">앱으로 설치하는 법</InstallGuide>
    </main>
  );
}
