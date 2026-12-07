// M5.6B.3 recipient authorization + private image delivery (server only). Dependencies are injected for testing.
// Authorization uses only the SHA-256 hash of the token via share_resolve; it never decrypts and never needs SHARE_TOKEN_KEY.
// Never logs tokens, hashes, ids or signed URLs.
import { z } from "zod";
import { hashShareToken, TOKEN_RE } from "./share-token.server";
import type { SharedStoryResult } from "./share-schema";

export const SIGNED_URL_TTL_SECONDS = 900;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCENE_FILE = /^scene-([1-6])\.webp$/;

type Err = { code?: string; message?: string } | null;
export interface RecipientDeps {
  resolve: (hash: string) => Promise<{ data: unknown; error: Err }>;
  loadStory: (storyId: string, ownerId: string) => Promise<{ data: unknown; error: Err }>; // completed row's `story` JSON or null
  listFolder: (prefix: string) => Promise<{ data: { name: string }[] | null; error: Err }>;
  signUrls: (paths: string[], ttl: number) => Promise<{ data: { path: string | null; signedUrl: string | null; error: string | null }[] | null; error: Err }>;
  now?: () => number;
}

const MAX_SCENES = 6, MAX_LABELS = 10, MAX_QUESTIONS = 10;
const longer = (v: unknown, max: number): boolean => Array.isArray(v) && v.length > max;

/**
 * Zod 3 applies an array's `.max()` only after visiting every element. This reads only `.length` of the three
 * bounded lists (and loops over at most MAX_SCENES scenes), so an oversized stored story is refused without a walk.
 */
export function storedStoryOversized(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const o = data as Record<string, unknown>;
  const scenes = o["scenes"];
  if (longer(scenes, MAX_SCENES) || longer(o["discussionQuestions"], MAX_QUESTIONS)) return true;
  if (!Array.isArray(scenes)) return false;
  for (const sc of scenes) {
    if (typeof sc === "object" && sc !== null && longer((sc as Record<string, unknown>)["labels"], MAX_LABELS)) return true;
  }
  return false;
}

/** Read-time contract, constrained so only the expected nested shape can pass. */
const storedStorySchema = z.object({
  title: z.string().min(1).max(200),
  language: z.enum(["en", "ru"]).optional(),
  scenes: z.array(z.object({
    text: z.string().max(4000),
    illustration: z.object({ emoji: z.string().max(32), caption: z.string().max(300), tone: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]) }),
    labels: z.array(z.string().max(80)).max(MAX_LABELS).optional(),
  })).min(1).max(MAX_SCENES),
  discussionQuestions: z.array(z.string().max(600)).max(MAX_QUESTIONS),
});

const UNAVAILABLE = { status: "unavailable" } as const;
const ERROR = { status: "error" } as const;
const log = (stage: string, e?: Err) => console.error(`[share-recipient] ${stage}`, e?.code ?? "");

type Identity = { story: string; owner: string };
async function resolveOnce(deps: RecipientDeps, hash: string): Promise<Identity | null | "error"> {
  const r = await deps.resolve(hash);
  if (r.error) { log("resolve", r.error); return "error"; }
  if (!Array.isArray(r.data)) { log("resolve shape"); return "error"; }
  if (r.data.length === 0) return null;
  const row = r.data[0] as { story_id?: unknown; owner_id?: unknown };
  if (r.data.length !== 1 || typeof row.story_id !== "string" || typeof row.owner_id !== "string" || !UUID.test(row.story_id) || !UUID.test(row.owner_id)) {
    log("resolve shape"); return "error";
  }
  return { story: row.story_id, owner: row.owner_id };
}

export function isShareToken(t: unknown): t is string { return typeof t === "string" && TOKEN_RE.test(t); }

export async function getSharedStoryForToken(deps: RecipientDeps, token: unknown): Promise<SharedStoryResult> {
  try {
    if (!isShareToken(token)) return UNAVAILABLE; // no privileged call for malformed input
    const hash = await hashShareToken(token);
    const who = await resolveOnce(deps, hash);
    if (who === "error") return ERROR;
    if (!who) return UNAVAILABLE; // unknown, revoked, incomplete, pending or deleted — indistinguishable

    const row = await deps.loadStory(who.story, who.owner);
    if (row.error) { log("load", row.error); return ERROR; }
    if (row.data == null) return UNAVAILABLE; // vanished between steps
    if (storedStoryOversized(row.data)) { log("story shape"); return UNAVAILABLE; } // same outcome as any other bad shape
    const parsed = storedStorySchema.safeParse(row.data);
    if (!parsed.success) { log("story shape"); return UNAVAILABLE; }
    const s = parsed.data;
    // Explicit projection: nothing from the stored object is spread.
    const story = {
      title: s.title,
      language: s.language ?? "en",
      scenes: s.scenes.map((sc, i) => ({
        position: i + 1,
        text: sc.text,
        illustration: { emoji: sc.illustration.emoji, caption: sc.illustration.caption, tone: sc.illustration.tone },
        ...(sc.labels ? { labels: [...sc.labels] } : {}),
      })),
      discussionQuestions: [...s.discussionQuestions],
    };

    // Images: prefix derived only from the resolved identity; only canonical scene files for existing scenes.
    const prefix = `${who.owner}/${who.story}`;
    const listed = await deps.listFolder(prefix);
    if (listed.error || !listed.data) { log("list", listed.error); return ERROR; } // never "zero pictures" on failure
    const positions = [...new Set(listed.data
      .map((f) => SCENE_FILE.exec(f.name)?.[1])
      .filter((n): n is string => !!n)
      .map(Number)
      .filter((n) => n <= story.scenes.length))].sort((a, b) => a - b);
    const expiresAt = new Date((deps.now ?? Date.now)() + SIGNED_URL_TTL_SECONDS * 1000).toISOString(); // taken before signing: conservative
    let images: { position: number; url: string }[] = [];
    if (positions.length) {
      const paths = positions.map((n) => `${prefix}/scene-${n}.webp`);
      const signed = await deps.signUrls(paths, SIGNED_URL_TTL_SECONDS);
      if (signed.error || !signed.data || signed.data.length !== paths.length) { log("sign", signed.error); return ERROR; }
      for (let i = 0; i < paths.length; i++) {
        const it = signed.data[i]!;
        if (it.error || !it.signedUrl || it.path !== paths[i]) { log("sign item"); return ERROR; }
        images.push({ position: positions[i]!, url: it.signedUrl });
      }
    }

    // Final recheck: same hash must still resolve to the same identity, or everything prepared is discarded.
    const again = await resolveOnce(deps, hash);
    if (again === "error") { images = []; return ERROR; }
    if (!again || again.story !== who.story || again.owner !== who.owner) { images = []; return UNAVAILABLE; }
    return { status: "ok", story, images, expiresAt };
  } catch {
    log("unexpected");
    return ERROR;
  }
}

/** Production dependencies over a trusted service-role client (also used by the live test). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function recipientDeps(admin: any): RecipientDeps {
  const bucket = () => admin.storage.from("story-images");
  return {
    resolve: (hash) => admin.rpc("share_resolve", { _hash: hash }),
    loadStory: async (id, owner) => {
      const r = await admin.from("stories").select("story").eq("id", id).eq("owner_id", owner).not("saved_at", "is", null).maybeSingle();
      return { data: r.data?.story ?? null, error: r.error };
    },
    listFolder: (prefix) => bucket().list(prefix, { limit: 100 }),
    signUrls: (paths, ttl) => bucket().createSignedUrls(paths, ttl),
  };
}
