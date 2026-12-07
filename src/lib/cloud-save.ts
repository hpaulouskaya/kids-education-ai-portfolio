// M5.3: save an approved story + its local illustrations to Lovable Cloud.
// Status is always read from the cloud for the signed-in account (RLS), never from a local marker.
import type { Story } from "@/data/mockStory";
import { supabase as defaultClient } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { loadIllustration } from "./illustration-store";

export const BUCKET = "story-images";
export const imagePath = (userId: string, storyId: string, sceneId: number) => `${userId}/${storyId}/scene-${sceneId}.webp`;

export type CloudStatus = "not_saved" | "incomplete" | "saved" | "deleted" | "deletion_pending";
export type SaveResult = { ok: true; imageCount: number; alreadySaved: boolean } | { ok: false; error: string };

type Client = typeof defaultClient;
export type SaveDeps = {
  client?: Client;
  loadImage?: (draftId: string, sceneId: number) => Promise<Blob | null>;
  toWebp?: (blob: Blob) => Promise<Blob>;
  /** Asked before every request is sent. False stops the save: nothing further is sent under whatever session is current now. */
  guard?: () => Promise<boolean>;
};
const CANCELLED: SaveResult = { ok: false, error: "cancelled" };

/** Cloud-verified status of this story for the current session's account. */
export async function getCloudStatus(storyId: string, client: Client = defaultClient): Promise<CloudStatus> {
  // A tombstone wins; a failed tombstone lookup is an error, never "not deleted".
  const t = await client.from("deleted_stories").select("story_id, completed_at").eq("story_id", storyId).maybeSingle();
  if (t.error) throw t.error;
  if (t.data) return (t.data as { completed_at?: string | null }).completed_at === null ? "deletion_pending" : "deleted";
  const { data, error } = await client.from("stories").select("saved_at").eq("id", storyId).maybeSingle();
  if (error) throw error;
  if (!data) return "not_saved";
  return data.saved_at ? "saved" : "incomplete";
}

export async function blobToWebp(blob: Blob, maxWidth = 1024, quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxWidth / bmp.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", quality));
  if (!out) throw new Error("Could not convert picture");
  return out;
}

export async function saveApprovedStory(
  { story, storyId, userId, storyType }: { story: Story; storyId: string; userId: string; storyType: string },
  deps: SaveDeps = {},
): Promise<SaveResult> {
  const client = deps.client ?? defaultClient;
  const loadImage = deps.loadImage ?? (async (d, s) => (await loadIllustration(d, s, userId))?.blob ?? null);
  const go = async () => (deps.guard ? deps.guard() : true);
  const toWebp = deps.toWebp ?? blobToWebp;
  try {
    // 1. A completed story is never touched again.
    if (!(await go())) return CANCELLED;
    const status = await getCloudStatus(storyId, client);
    if (status === "deleted" || status === "deletion_pending") return { ok: false, error: "deleted" };
    if (status === "saved") {
      const { data } = await client.from("stories").select("image_count").eq("id", storyId).maybeSingle();
      return { ok: true, imageCount: data?.image_count ?? 0, alreadySaved: true };
    }
    // 2. Insert-only: an existing (incomplete) row is never overwritten. The owner is sent explicitly,
    // so the database refuses the row if the request goes out under a different account.
    if (!(await go())) return CANCELLED;
    const { error: insErr } = await client.from("stories").upsert(
      { id: storyId, owner_id: userId, title: story.title, language: story.language ?? "en", child_age: story.childAge, story_type: storyType, story: story as unknown as Json },
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (insErr) throw insErr;
    // 3. Upload every local picture to its fixed path (safe to repeat).
    let count = 0;
    for (const scene of story.scenes) {
      const blob = await loadImage(storyId, scene.id);
      if (!blob) continue;
      const webp = await toWebp(blob);
      if (!(await go())) return CANCELLED;
      const { error } = await client.storage.from(BUCKET).upload(imagePath(userId, storyId, scene.id), webp, { upsert: true, contentType: "image/webp" });
      if (error) throw error;
      count++;
    }
    // 4. Mark complete only if still incomplete, then confirm by reading back.
    if (!(await go())) return CANCELLED;
    const { error: upErr } = await client.from("stories").update({ saved_at: new Date().toISOString(), image_count: count }).eq("id", storyId).is("saved_at", null);
    if (upErr) throw upErr;
    if (!(await go())) return CANCELLED;
    if ((await getCloudStatus(storyId, client)) !== "saved") throw new Error("Save not confirmed");
    return { ok: true, imageCount: count, alreadySaved: false };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Save failed" };
  }
}
