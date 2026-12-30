import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { KakaoButton } from "@/app/login/kakao-button";
import { joinGroup } from "@/app/(app)/actions";

export const instant = false;

/** 초대 링크: 로그인 전이면 카카오 로그인 후 이 화면으로 돌아오고, 로그인했으면 그룹 미리보기 + 참여. */
export default async function JoinPage({ params, searchParams }: PageProps<"/join/[code]">) {
  await connection();
  const { code } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const valid = /^[0-9a-f]{12}$/.test(code);
  const preview = claims?.claims && valid
    ? ((await supabase.rpc("invite_preview", { code })).data?.[0] as { name: string; members: number; already_member: boolean } | undefined)
    : undefined;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 bg-paper px-6">
      <div>
        <h1 className="text-3xl font-black tracking-tight">BOOMDDA.</h1>
        <p className="mt-3 text-lg font-bold">
          {preview ? <>&lsquo;{preview.name}&rsquo;에 초대받았어요.</> : "친구가 붐따에 초대했어요."}
        </p>
        {preview && <p className="mt-1 text-sm text-muted">지금 {preview.members}명이 지출을 겨루고 있어요.</p>}
      </div>

      {error && <p role="alert" className="rounded-lg bg-red/10 px-3 py-2 text-sm text-red">참여하지 못했어요. 링크가 바뀌었을 수 있어요. 친구에게 새 링크를 받아 주세요.</p>}

      {!claims?.claims ? (
        <>
          <KakaoButton next={`/join/${code}`} />
          <p className="text-xs text-muted">로그인하면 이 초대 화면으로 돌아와요.</p>
        </>
      ) : !valid || !preview ? (
        <>
          <p className="text-sm">초대 링크를 찾지 못했어요. 친구에게 새 링크를 받아 주세요.</p>
          <Link href="/" className="text-sm font-bold text-green underline">홈으로</Link>
        </>
      ) : preview.already_member ? (
        <Link href="/" className="min-h-11 rounded-[10px] border border-lime-line bg-lime px-4 py-3 text-center font-extrabold">
          이미 멤버예요. 홈으로
        </Link>
      ) : (
        <form action={joinGroup} className="grid gap-2">
          <input type="hidden" name="code" value={code} />
          <button className="min-h-11 rounded-[10px] border border-lime-line bg-lime font-extrabold">참여하기</button>
          <p className="text-xs text-muted">참여하면 내 지출이 이 그룹 멤버에게도 보여요. 다른 그룹에도 그대로 남아 있어요.</p>
        </form>
      )}
    </main>
  );
}
