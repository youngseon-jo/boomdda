import { Suspense } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { UpdatePrompt } from "@/components/update-prompt";
import { ANDROID_RELEASE, androidAppOutdated } from "@/lib/app-release";
import { TabBar } from "@/components/tab-bar";
import { pendingCount } from "@/lib/data";

// Pages read the session cookie per request.
export const instant = false;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  await connection(); // per-request render: session cookie + current time
  const [inbox, agent] = await Promise.all([pendingCount(), headers().then((h) => h.get("user-agent"))]);
  return (
    <div className="mx-auto min-h-dvh w-full max-w-[640px] overflow-x-clip bg-paper px-[max(18px,env(safe-area-inset-left))] pt-[env(safe-area-inset-top)] pb-28 shadow-[0_0_64px_#2c302215]">
      {children}
      {agent?.includes("BoomddaAndroid/") && (
        <UpdatePrompt initialRelease={androidAppOutdated(agent) ? ANDROID_RELEASE : null} />
      )}
      <Suspense>
        <TabBar inboxCount={inbox} />
      </Suspense>
    </div>
  );
}
