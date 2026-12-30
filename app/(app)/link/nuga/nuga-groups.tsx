"use client";

import { useEffect, useState } from "react";
import { limeButton } from "@/lib/button-styles";
import { encodeNuga, type NugaRequest } from "@/lib/nuga-link";
import { nugaGroups } from "./actions";

type Groups = Awaited<ReturnType<typeof nugaGroups>>;

/** 이름을 가져갈 그룹 고르기. 그룹 이름과 닉네임만 넘긴다. */
export function NugaGroups({ request }: { request: Extract<NugaRequest, { type: "group" }> }) {
  const [groups, setGroups] = useState<Groups | "error" | null>(null);

  useEffect(() => {
    if (groups) return;
    let stale = false;
    const put = (value: Groups | "error") => { if (!stale) setGroups(value); };
    nugaGroups().then(put, () => put("error"));
    return () => { stale = true; };
  }, [groups]);

  const give = ({ name, me, members }: Groups[number]) => {
    window.location.assign(`${request.back}#boomdda=${encodeNuga({ state: request.state, group: { name, me, members } })}`);
  };

  return (
    <div className="grid gap-3">
      <h1 className="text-xl font-black">붐따에서 가져올 그룹</h1>
      <p>그룹 이름과 닉네임만 누가먹었어로 넘어가요. 거기서 그룹을 만들면 그룹 링크를 가진 사람은 로그인하지 않아도 이름을 볼 수 있어요.</p>
      {!groups && <p className="text-muted">불러오는 중이에요.</p>}
      {groups === "error" && (
        <p role="alert" className="font-bold">
          그룹을 불러오지 못했어요.{" "}
          <button type="button" className="min-h-11 underline" onClick={() => setGroups(null)}>다시 불러오기</button>
        </p>
      )}
      {groups && groups !== "error" && !groups.length && <p className="text-muted">친구와 함께 있는 그룹이 없어요. 누가먹었어로 돌아가서 이름을 직접 적어 주세요.</p>}
      <ul className="grid gap-2">
        {groups && groups !== "error" && groups.map((g) => (
          <li key={g.id} className="grid gap-2 rounded-[14px] border border-line bg-card p-3">
            <h2 className="break-words font-extrabold">{g.name} <small className="font-medium text-muted">{g.members.length + 1}명</small></h2>
            <p className="break-words">{g.me}(나), {g.members.join(", ")}</p>
            <button type="button" aria-label={`${g.name} 가져가기`} className={`${limeButton} min-h-11`} onClick={() => give(g)}>가져가기</button>
          </li>
        ))}
      </ul>
      <a className="py-2 text-center font-bold" href={request.back}>취소하고 돌아가기</a>
    </div>
  );
}
