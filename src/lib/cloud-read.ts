// M5.4: read-only access to a completed cloud story under the signed-in parent's session (RLS).
// Never writes rows or files; never touches sessionStorage or IndexedDB.
import { z } from "zod";
import type { Story } from "@/data/mockStory";
import { supabase as defaultClient } from "@/integrations/supabase/client";
import { BUCKET } from "./cloud-save";

type Client = typeof defaultClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isStoryId = (id: string) => UUID.test(id);

/** Minimal read-time contract; deliberately looser than generation limits so saved stories always open unchanged. */
const storedStorySchema = z.object({
  title: z.string(),
  childAge: z.number(),
  language: z.enum(["en", "ru"]).optional(),
  scenes: z.array(z.object({
    id: z.number(),
    text: z.string(),
    illustration: z.object({ emoji: z.string(), caption: z.string(), tone: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]) }),
    labels: z.array(z.string()).optional(),
  })).min(1),
  discussionQuestions: z.array(z.string()),
});

export type CloudStoryResult =
  | { kind: "ok"; story: Story; storyType: string }
  | { kind: "invalid_id" }
  | { kind: "not_found" }
  | { kind: "unsupported" }
  | { kind: "error" };

export async function fetchCloudStory(storyId: string, client: Client = defaultClient): Promise<CloudStoryResult> {
  if (!isStoryId(storyId)) return { kind: "invalid_id" };
  try {
    const t = await client.from("deleted_stories").select("story_id").eq("story_id", storyId).maybeSingle();
    if (t.error) return { kind: "error" };
    if (t.data) return { kind: "not_found" }; // deleted or being deleted
    const { data, error } = await client.from("stories").select("story, story_type").eq("id", storyId).not("saved_at", "is", null).maybeSingle();
    if (error) return { kind: "error" };
    if (!data) return { kind: "not_found" }; // missing, other account, or incomplete — same answer
    const parsed = storedStorySchema.safeParse(data.story);
    if (!parsed.success) return { kind: "unsupported" };
    return { kind: "ok", story: data.story as unknown as Story, storyType: data.story_type };
  } catch {
    return { kind: "error" };
  }
}

/** Scene numbers that actually have a picture file. Throws on listing failure (never "zero pictures"). */
export async function listSceneImages(userId: string, storyId: string, client: Client = defaultClient): Promise<number[]> {
  const { data, error } = await client.storage.from(BUCKET).list(`${userId}/${storyId}`, { limit: 100 });
  if (error || !data) throw new Error("list failed");
  const scenes = new Set<number>();
  for (const f of data) {
    const m = /^scene-(\d+)\.webp$/.exec(f.name);
    if (m) scenes.add(Number(m[1]));
  }
  return [...scenes].sort((a, b) => a - b);
}

export async function downloadSceneImage(userId: string, storyId: string, sceneId: number, client: Client = defaultClient): Promise<Blob> {
  const { data, error } = await client.storage.from(BUCKET).download(`${userId}/${storyId}/scene-${sceneId}.webp`);
  if (error || !data) throw new Error("download failed");
  return data;
}
