import Link from "next/link";
import { pickDate, session } from "@/lib/data";
import { QuickEntry } from "./quick-entry";
import { PasteReview } from "./paste-review";
import { PhotoReview } from "./photo-review";

const MODES = [
  ["quick", "직접 입력"],
  ["photo", "사진"],
  ["paste", "텍스트"],
  ["excel", "엑셀"],
] as const;

export default async function EntryPage({ searchParams }: PageProps<"/entry">) {
  const sp = await searchParams;
  const date = await pickDate(sp.date);
  const mode = MODES.some(([k]) => k === sp.mode) ? (sp.mode as string) : "quick";
  const { supabase, userId } = await session();
  const [fixed, remembered] = await Promise.all([
    supabase.from("fixed_costs").select("name,fixed_kind").eq("user_id", userId),
    supabase.from("merchant_aliases").select("raw_merchant, name").eq("user_id", userId),
  ]);
  if (fixed.error || remembered.error) throw new Error("고정비와 기억한 이름을 불러오지 못했어요.");
  const fixedNames = fixed.data;
  const aliases = remembered.data;

  return (
    <main className="pt-4">
      <h1 className="mb-3 text-xl font-black">지출 입력</h1>
      <nav aria-label="입력 방법" className="mb-3 flex flex-wrap gap-1.5">
        {MODES.map(([k, label]) => (
          <Link
            key={k}
            href={`/entry?date=${date}&mode=${k}`}
            aria-current={mode === k ? "page" : undefined}
            className={`rounded-[10px] border px-3 py-2 text-sm font-extrabold ${mode === k ? "border-lime-line bg-lime" : "border-line bg-card"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {mode === "quick" ? (
        <QuickEntry key={date} date={date} aliases={aliases} fixedNames={fixedNames} />
      ) : mode === "paste" || mode === "excel" ? (
        <PasteReview key={mode} date={date} aliases={aliases} fixedNames={fixedNames} excel={mode === "excel"} />
      ) : (
        <PhotoReview key={date} aliases={aliases} fixedNames={fixedNames} date={date} />
      )}
    </main>
  );
}
