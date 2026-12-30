import { pickDate, session } from "@/lib/data";
import { NugaLink } from "./nuga-link";

export default async function NugaLinkPage() {
  const today = await pickDate(undefined);
  await session();
  return (
    <main className="pt-4">
      <NugaLink origin={process.env.NEXT_PUBLIC_NUGA_ORIGIN ?? ""} today={today} />
    </main>
  );
}
