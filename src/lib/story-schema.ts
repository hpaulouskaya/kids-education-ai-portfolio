import { z } from "zod";

export const storyInputSchema = z.object({
  age: z.number().int().min(5).max(8),
  language: z.enum(["en", "ru"]),
  situation: z.string().trim().min(1, "Please describe the situation.").max(1000),
  goal: z.string().trim().max(300).optional().default(""),
  storyType: z.enum(["social", "discover"]).default("social"),
});
export type StoryInput = z.infer<typeof storyInputSchema>;

export const generatedStorySchema = z.object({
  title: z.string().trim().min(1).max(120),
  scenes: z
    .array(
      z.object({
        id: z.number().int(),
        text: z.string().trim().min(1).max(1000),
        illustration: z.object({
          emoji: z.string().trim().min(1).max(16),
          caption: z.string().trim().min(1).max(80),
          tone: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
        }),
      }),
    )
    .length(6),
  discussionQuestions: z.array(z.string().trim().min(1).max(300)).min(2).max(4),
});
export type GeneratedStory = z.infer<typeof generatedStorySchema>;

export type GenerateResult =
  | { ok: true; story: GeneratedStory & { childAge: number; language: "en" | "ru" } }
  | { ok: false; error: string; code?: import("./ai-access").AiAccessCode };
