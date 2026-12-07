// Server-only: reserve AI quota for a verified user, then (only on "ok") run the paid provider work.
import type { AiAccessCode, AiKind } from "./ai-access";
import type { GenerateResult, StoryInput } from "./story-schema";
import type { IllustrationData, IllustrationResult } from "./illustration-schema";

export type Reservation = "ok" | "user_limit" | "global_limit" | "error";
type Denied = { ok: false; error: string; code: AiAccessCode };

/** Trusted reservation via the service-role client. Any failure or unexpected value fails closed. */
export async function reserveQuota(userId: string, kind: AiKind): Promise<Reservation> {
  if (typeof userId !== "string" || !userId) return "error";
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("reserve_ai_quota", { _user: userId, _kind: kind });
    if (r.error) { console.error("AI quota reservation failed", r.error.code); return "error"; }
    return r.data === "ok" || r.data === "user_limit" || r.data === "global_limit" ? r.data : "error";
  } catch {
    console.error("AI quota reservation failed");
    return "error";
  }
}

function denied(r: Exclude<Reservation, "ok">): Denied {
  return r === "user_limit"
    ? { ok: false, code: "limit_reached", error: "Daily limit reached." }
    : { ok: false, code: "unavailable", error: "Temporarily unavailable." };
}

export async function generateStoryForUser(data: StoryInput, userId: string, reserve = reserveQuota): Promise<GenerateResult> {
  const r = await reserve(userId, "story");
  if (r !== "ok") return denied(r);
  const { generatedStorySchema } = await import("./story-schema");
  const { generateStoryText, StoryAiError } = await import("./story-ai.server");
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) return { ok: false, error: "The story service is not configured." };
  try {
    const raw = await generateStoryText(data, apiKey);
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return { ok: false, error: "The AI returned an unreadable story. Please try again." }; }
    const parsed = generatedStorySchema.safeParse(json);
    if (!parsed.success) {
      console.error("Invalid story shape", parsed.error.issues.slice(0, 5));
      return { ok: false, error: "The AI returned an incomplete story. Please try again." };
    }
    const scenes = parsed.data.scenes.map((s, i) => ({ ...s, id: i + 1 }));
    return { ok: true, story: { ...parsed.data, scenes, childAge: data.age, language: data.language } };
  } catch (e) {
    if (e instanceof StoryAiError) return { ok: false, error: e.userMessage };
    console.error("Story generation failed", e);
    return { ok: false, error: "Something went wrong while creating the story. Please try again." };
  }
}

/** One reservation covers both paid calls: scene planning and image generation/edit. */
export async function generateIllustrationForUser(data: IllustrationData, userId: string, reserve = reserveQuota): Promise<IllustrationResult> {
  const r = await reserve(userId, "illustration");
  if (r !== "ok") return denied(r);
  const { planScene, buildImagePrompt, generateSceneImage, generateSceneImageWithReference, IllustrationError } =
    await import("./illustration-ai.server");
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) return { ok: false, error: "The illustration service isn't configured." };
  const t0 = Date.now();
  try {
    const { characters, direction } = await planScene(data, apiKey);
    const prompt = buildImagePrompt(data, characters, direction);
    const image = data.referenceImage
      ? await generateSceneImageWithReference(prompt, data.referenceImage, apiKey)
      : await generateSceneImage(prompt, apiKey);
    const ms = Date.now() - t0;
    console.log(`Scene ${data.sceneIndex + 1} illustration generated in`, ms, "ms");
    return { ok: true, image, ms, characters, direction };
  } catch (e) {
    if (e instanceof IllustrationError) return { ok: false, error: e.userMessage };
    console.error("Illustration error", e);
    return { ok: false, error: "Something went wrong while drawing. Please try again." };
  }
}
