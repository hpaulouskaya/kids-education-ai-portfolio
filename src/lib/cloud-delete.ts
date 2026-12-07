// M5.5B: permanent story deletion under the parent's own session.
// begin_story_deletion (durable tombstone) -> remove picture files -> finish_story_deletion
// (real object count + physical row delete, verified in the database). Never reports success otherwise.
import { supabase as defaultClient } from "@/integrations/supabase/client";
import { BUCKET } from "./cloud-save";
import { deleteDraftIllustrations } from "./illustration-store";
import { storyStore } from "./story-store";

type Client = typeof defaultClient;
export type DeleteDeps = { client?: Client; clearLocal?: (storyId: string) => Promise<void> };

/** not_started: no durable marker confirmed (story still visible). pending: marker committed, cleanup unfinished. */
export type DeleteOutcome = "deleted" | "pending" | "not_started";
const MAX_ROUNDS = 3;

/** Like clearLocalCopy but reports whether both local stores were really cleared. */
export async function clearLocalCopyStrict(storyId: string): Promise<boolean> {
  try { storyStore.clearIfDraft(storyId); await deleteDraftIllustrations(storyId); return true; } catch { return false; }
}

export async function clearLocalCopy(storyId: string) {
  storyStore.clearIfDraft(storyId);
  await deleteDraftIllustrations(storyId).catch(() => {});
}

async function rpc(client: Client, fn: "begin_story_deletion" | "finish_story_deletion", id: string): Promise<string | null> {
  const { data, error } = await client.rpc(fn, { _id: id });
  return error || typeof data !== "string" ? null : data;
}

/** Remove every listed file in the folder, then let the database confirm. */
export async function finishDeletion(storyId: string, userId: string, deps: DeleteDeps = {}): Promise<"deleted" | "pending"> {
  const client = deps.client ?? defaultClient;
  const clearLocal = deps.clearLocal ?? clearLocalCopy;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const folder = `${userId}/${storyId}`;
      const { data, error } = await client.storage.from(BUCKET).list(folder, { limit: 100 });
      if (error || !data) return "pending";
      const paths = data.filter((f) => f.name && f.id !== null).map((f) => `${folder}/${f.name}`);
      if (paths.length) {
        const rm = await client.storage.from(BUCKET).remove(paths);
        if (rm.error) return "pending";
      }
      const r = await rpc(client, "finish_story_deletion", storyId);
      if (r === "deleted" || r === "already_deleted") { await clearLocal(storyId); return "deleted"; }
      if (r !== "pictures_remain") return "pending";
    }
    return "pending";
  } catch {
    return "pending";
  }
}

export async function deleteStory(storyId: string, userId: string, deps: DeleteDeps = {}): Promise<DeleteOutcome> {
  const client = deps.client ?? defaultClient;
  let begun = false;
  try {
    const r = await rpc(client, "begin_story_deletion", storyId);
    begun = r === "pending" || r === "already_pending" || r === "already_deleted";
    if (!begun && r === null) {
      // The call may have committed before the reply was lost: confirm the marker before going on.
      const { data, error } = await client.from("deleted_stories").select("story_id").eq("story_id", storyId).maybeSingle();
      begun = !error && !!data;
    }
  } catch { begun = false; }
  if (!begun) return "not_started";
  return finishDeletion(storyId, userId, deps);
}

export type PendingResult = { kind: "ok"; ids: string[] } | { kind: "error" };

/** Deletions this parent started that have not been confirmed complete. Errors are never "none". */
export async function listPendingDeletions(client: Client = defaultClient): Promise<PendingResult> {
  try {
    const { data, error } = await client.from("deleted_stories").select("story_id").is("completed_at", null).limit(500);
    if (error || !data) return { kind: "error" };
    return { kind: "ok", ids: data.map((r) => r.story_id) };
  } catch { return { kind: "error" }; }
}

/** Completed deletions where late picture files still exist (real count in the database). */
export async function listOrphanedDeletions(client: Client = defaultClient): Promise<string[]> {
  try {
    const { data, error } = await client.rpc("list_orphaned_deletions");
    return error || !Array.isArray(data) ? [] : (data as unknown as string[]);
  } catch { return []; }
}

/** Is this id tombstoned for the current parent? Throws on lookup failure (never "not deleted"). */
export async function isDeleted(storyId: string, client: Client = defaultClient): Promise<boolean> {
  const { data, error } = await client.from("deleted_stories").select("story_id").eq("story_id", storyId).maybeSingle();
  if (error) throw error;
  return !!data;
}
