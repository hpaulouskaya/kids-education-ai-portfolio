import { z } from "zod";

export const characterSchemaZ = z.object({
  name: z.string().max(200),
  approximateAge: z.string().max(200),
  hairstyle: z.string().max(200),
  hairColor: z.string().max(200),
  clothing: z.string().max(300),
  distinctiveDetail: z.string().max(300),
});
export type Character = z.infer<typeof characterSchemaZ>;

/** List limits, shared by the schema and by the early check in parseIllustrationInput. */
export const MAX_ILLUSTRATION_SCENES = 6;
export const MAX_ILLUSTRATION_CHARACTERS = 4;

export const illustrationInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    childAge: z.number().int().min(5).max(8),
    scenes: z.array(z.string().trim().min(1).max(1000)).min(1).max(MAX_ILLUSTRATION_SCENES),
    caption: z.string().trim().min(1).max(80),
    tone: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    /** 0 = scene 1 … 5 = scene 6. */
    sceneIndex: z.number().int().min(0).max(5).optional().default(0),
    /** Character sheets for all recurring characters, reused across scenes. */
    characters: z.array(characterSchemaZ).max(MAX_ILLUSTRATION_CHARACTERS).optional(),
    /** Scene 1 picture as a compact JPEG data URL (required for scene 2). */
    referenceImage: z.string().startsWith("data:image/").max(1_500_000).optional(),
    /** Saved staging direction of the previous scene (composition memory), for comparison only. */
    previousDirection: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((d) => d.sceneIndex === 0 || !!d.referenceImage, {
    message: "Scenes 2–6 need the scene 1 illustration as a reference.",
    path: ["referenceImage"],
  });
export type IllustrationInput = z.input<typeof illustrationInputSchema>;
export type IllustrationData = z.output<typeof illustrationInputSchema>;

/**
 * Zod 3 applies an array's `.max()` only after it has visited every element, so an oversized list costs
 * time and memory per element. This reads only `.length` and never touches an element.
 * Returns the offending field and its limit, or null. Anything that is not an oversized list is left to the schema.
 */
export function oversizedIllustrationList(
  d: unknown,
): { field: "scenes" | "characters"; max: number } | null {
  if (typeof d !== "object" || d === null) return null;
  const o = d as Record<string, unknown>;
  const scenes = o["scenes"];
  if (Array.isArray(scenes) && scenes.length > MAX_ILLUSTRATION_SCENES)
    return { field: "scenes", max: MAX_ILLUSTRATION_SCENES };
  const characters = o["characters"];
  if (Array.isArray(characters) && characters.length > MAX_ILLUSTRATION_CHARACTERS)
    return { field: "characters", max: MAX_ILLUSTRATION_CHARACTERS };
  return null;
}

/** Server-side entry point: size check first, then the unchanged schema. Throws ZodError either way. */
export function parseIllustrationInput(d: unknown): IllustrationData {
  const big = oversizedIllustrationList(d);
  if (big) {
    throw new z.ZodError([
      {
        code: "too_big",
        type: "array",
        maximum: big.max,
        inclusive: true,
        exact: false,
        path: [big.field],
        message: `Array must contain at most ${big.max} element(s)`,
      },
    ]);
  }
  return illustrationInputSchema.parse(d);
}

export type IllustrationResult =
  | { ok: true; image: string; ms: number; characters: Character[]; direction: string }
  | { ok: false; error: string; code?: import("./ai-access").AiAccessCode };
