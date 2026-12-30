import { restoreTrashed } from "../actions";
import { SelectAll } from "@/components/select-all";
import { ENTRY_COLS, session, type Entry } from "@/lib/data";
import { won } from "@/lib/ledger";

/** 휴지통: trashed entries, restorable (permanent purge after 30 days is a server job). */
export default async function TrashPage() {
  const s = await session();
  const { data } = await s.supabase.from("entries").select(ENTRY_COLS).eq("user_id", s.userId).not("trashed_at", "is", null).order("trashed_at", { ascending: false });
  // An installment shows once (its 1st 회차) and restores as a whole.
  const items = ((data ?? []) as unknown as Entry[]).filter((e) => !e.installment_id || e.installment_no === 1);

  return (
    <main className="pt-4">
      <h1 className="text-xl font-black">휴지통</h1>
      <p className="mt-1 text-sm text-muted">30일이 지나면 영구 삭제돼요. 그 전에는 되돌릴 수 있어요.</p>
      {items.length > 0 && (
        <form action={restoreTrashed} className="mt-3">
          <input type="hidden" name="back" value="/trash" />
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
            <SelectAll name="pick" label="모두 선택" />
            <button className="min-h-11 rounded-[10px] border border-lime-line bg-lime px-3 text-sm font-extrabold">선택한 항목 복원</button>
          </div>
          <ul>
            {items.map((e) => {
              const pick = e.installment ? `i:${e.installment_id}` : `e:${e.id}`;
              return (
                <li key={e.id} className="flex min-h-[46px] items-center gap-2 border-b border-line py-2">
                  <input type="checkbox" name="pick" value={pick} aria-label={`${e.name} 선택`} className="size-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <strong>{e.name}</strong>
                    <small className="block text-xs text-muted">
                      {e.date} · {e.installment ? `할부 ${e.installment.months}개월 · 총 ${won(e.installment.total - e.installment.canceled_amount)}` : won(e.amount)}
                    </small>
                  </div>
                  <button name="one" value={pick} className="rounded-[10px] border border-lime-line bg-lime px-3 py-2 text-sm font-extrabold">복원</button>
                </li>
              );
            })}
          </ul>
        </form>
      )}
      {!items.length && <p className="py-3.5 text-muted">휴지통이 비어 있어요.</p>}
    </main>
  );
}
