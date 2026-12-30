"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { limeButton } from "@/lib/button-styles";
import { NUGA_PENDING, nugaLines, parseNugaRequest, type NugaPreview, type NugaRequest } from "@/lib/nuga-link";
import { nugaPreview, nugaRun } from "./actions";
import { NugaGroups } from "./nuga-groups";
import { NugaPick } from "./nuga-pick";

const onHash = (fn: () => void) => {
  addEventListener("hashchange", fn);
  return () => removeEventListener("hashchange", fn);
};
const pending = () => { try { return sessionStorage.getItem(NUGA_PENDING); } catch { return null; } };
// 로그인하고 돌아온 직후에는 둔 요청을 주소로 되돌릴 때까지 '불러오는 중'으로 둔다.
const readHash = () => location.hash || (pending() ? null : "");

const title = (text: string) => <h1 className="text-xl font-black">{text}</h1>;

export function NugaLink({ origin, today }: { origin: string; today: string }) {
  // # 뒤의 내용은 브라우저에서만 읽을 수 있다. 서버에서 그릴 때는 null.
  const hash = useSyncExternalStore(onHash, readHash, () => null);
  const request = useMemo<NugaRequest | null | undefined>(() => (hash === null ? undefined : parseNugaRequest(hash, origin)), [hash, origin]);
  const [loaded, setLoaded] = useState<{ request: NugaRequest; preview: NugaPreview } | null>(null);
  const [error, setError] = useState("");
  const [saving, start] = useTransition();

  useEffect(() => {
    const kept = pending();
    if (!kept) return;
    sessionStorage.removeItem(NUGA_PENDING);
    if (!location.hash) location.replace(kept); // hashchange가 다시 읽게 한다
  }, []);

  const load = useCallback(() => {
    if (!request || (request.type !== "apply" && request.type !== "revert")) return;
    const ids = request.type === "apply" ? request.items.flatMap((i) => (i.entry === null ? [] : [i.entry])) : [];
    nugaPreview(ids, request.keep, request.key).then((preview) => setLoaded({ request, preview }), () => setError("기록을 불러오지 못했어요."));
  }, [request]);
  useEffect(load, [load]);

  if (request === undefined) return <p className="text-muted">불러오는 중이에요.</p>;
  if (request === null) return <div className="grid gap-3">{title("누가먹었어 연동")}<p>열 수 없는 요청이에요. 누가먹었어로 돌아가서 다시 눌러 주세요. 로그인한 직후라면 한 번 더 누르면 돼요.</p>
      {origin && <a className={`${limeButton} grid min-h-11 place-items-center text-center`} href={origin}>누가먹었어로 돌아가기</a>}
    </div>;

  if (request.type === "import") return <NugaPick key={hash} request={request} today={today} />;
  if (request.type === "group") return <NugaGroups key={hash} request={request} />;

  // 주소가 바뀌면 앞 요청의 미리보기로 확인하지 못하게 한다.
  const preview = loaded?.request === request ? loaded.preview : null;
  const { lines, missing } = preview ? nugaLines(request, preview) : { lines: [], missing: false };
  const past = lines.some((l) => l.date && l.date.slice(0, 7) < today.slice(0, 7));

  const run = () => start(async () => {
    setError("");
    const result = await nugaRun(hash!, Object.fromEntries(preview!.entries.map((e) => [e.id, { name: e.name, amount: e.amount }])));
    if ("url" in result) window.location.href = result.url;
    else { setError(result.error); setLoaded(null); load(); } // 그사이 바뀐 내용으로 다시 확인하게 한다
  });

  return (
    <div className="grid gap-3">
      {title("누가먹었어 연동")}
      <p>{request.type === "apply" ? "내 몫만 남도록 이렇게 바꿔요. 이름도 바뀌면 함께 보여 드려요." : "연동으로 바꾼 것을 원래대로 돌려요."}</p>
      {!preview && !error && <p className="text-muted">불러오는 중이에요.</p>}
      {missing && <p role="alert" className="font-bold">붐따에서 찾을 수 없는 기록이 있어 반영할 수 없어요. 누가먹었어에서 지출을 확인해 주세요.</p>}
      {preview && !missing && lines.length === 0 && <p className="text-muted">바꿀 것이 없어요.</p>}
      <ul className="grid gap-1.5">
        {lines.map((l) => (
          <li key={l.key} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-card px-3 py-2">
            <span>{l.date.slice(5)} {l.name}</span>
            <b>{l.text}</b>
          </li>
        ))}
      </ul>
      {past && <p className="rounded-[10px] border border-line bg-soft p-3 font-bold">지난달 기록이 바뀌어요. 지난 시즌 순위가 달라질 수 있고, 달라지면 그룹원에게 알림이 갈 수 있어요.</p>}
      {error && <p role="alert" className="font-bold">{error}</p>}
      <button type="button" className={`${limeButton} min-h-11`} disabled={saving || !preview || missing || lines.length === 0} onClick={run}>
        {saving ? "저장하는 중" : request.type === "apply" ? "이대로 반영" : "원래대로 되돌리기"}
      </button>
      <a className="py-2 text-center font-bold" href={request.back}>취소하고 돌아가기</a>
    </div>
  );
}
