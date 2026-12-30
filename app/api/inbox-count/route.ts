import { pendingCount } from "@/lib/data";

export async function GET() {
  return Response.json({ count: await pendingCount() }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
