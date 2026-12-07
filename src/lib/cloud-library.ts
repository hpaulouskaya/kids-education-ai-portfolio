// M5.5A: read-only list of the signed-in parent's completed cloud stories (owner-only via RLS).
// Metadata columns only — never the story JSON. Never writes rows or files.
import { supabase as defaultClient } from "@/integrations/supabase/client";

type Client = typeof defaultClient;

export const LIBRARY_LIMIT = 200;
export const LIBRARY_COLUMNS = "id, title, story_type, language, child_age, image_count, saved_at";

export type LibraryItem = {
  id: string; title: string; storyType: string; language: string; childAge: number; imageCount: number; savedAt: string;
};
export type LibraryResult = { kind: "ok"; items: LibraryItem[]; hasMore: boolean; pendingIds: string[] } | { kind: "error" };

export async function listSavedStories(client: Client = defaultClient): Promise<LibraryResult> {
  try {
    // Unfinished deletions are excluded in the query itself, so they never use up the display limit.
    const pending = await client.from("deleted_stories").select("story_id").is("completed_at", null).limit(500);
    if (pending.error || !pending.data) return { kind: "error" };
    const pendingIds = pending.data.map((r) => r.story_id);
    let q = client
      .from("stories")
      .select(LIBRARY_COLUMNS)
      .not("saved_at", "is", null);
    if (pendingIds.length) q = q.not("id", "in", `(${pendingIds.join(",")})`);
    const { data, error } = await q
      .order("saved_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(LIBRARY_LIMIT + 1); // one extra row tells us more exist
    if (error || !data) return { kind: "error" };
    const items = data.slice(0, LIBRARY_LIMIT).map((r) => ({
      id: r.id, title: r.title, storyType: r.story_type, language: r.language,
      childAge: r.child_age, imageCount: r.image_count, savedAt: r.saved_at as string,
    }));
    return { kind: "ok", items, hasMore: data.length > LIBRARY_LIMIT, pendingIds };
  } catch {
    return { kind: "error" };
  }
}
