import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ENTRY_COLS, type Entry } from "@/lib/data";
import { searchOr, searchPage } from "@/lib/feed-search";

type Filters = { q: string; bounds: { from: string; to: string }; before: string };
type Match = { id: number; date: string; counted_amount: number };

export async function loadSearchMatches(supabase: SupabaseClient, userIds: string[], filters: Filters) {
  const empty = { entries: [] as Entry[], count: 0, total: 0, next: "" };
  if (!filters.q || !userIds.length || filters.bounds.from > filters.bounds.to) return empty;
  const apply = (columns: string) => {
    const query = supabase.from("entries").select(columns)
      .in("user_id", userIds).is("trashed_at", null).lte("date", filters.bounds.to).or(searchOr(filters.q));
    return filters.bounds.from ? query.gte("date", filters.bounds.from) : query;
  };
  // Only the small fields necessary for exact totals are scanned, in stable batches.
  // The detailed records are loaded for the selected page, preserving full day cards.
  const matches: Match[] = [];
  let lastId = 0;
  for (;;) {
    const { data, error } = await apply("id,date,counted_amount").gt("id", lastId).order("id").limit(500);
    if (error) throw error;
    const batch = (data ?? []) as unknown as Match[];
    matches.push(...batch);
    if (batch.length < 500) break;
    lastId = batch[batch.length - 1].id;
  }
  const { page, next } = searchPage(matches, filters.before);
  const entries: Entry[] = [];
  for (let index = 0; index < page.length; index += 100) {
    const { data, error } = await apply(ENTRY_COLS).in("id", page.slice(index, index + 100).map(row => row.id));
    if (error) throw error;
    entries.push(...(data ?? []) as unknown as Entry[]);
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at) || b.id - a.id);
  return { entries, count: matches.length, total: matches.reduce((sum, item) => sum + item.counted_amount, 0),
    next };
}
