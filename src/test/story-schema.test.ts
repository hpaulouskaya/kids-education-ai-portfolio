import { describe, expect, it } from "vitest";
import { generatedStorySchema, storyInputSchema } from "@/lib/story-schema";

const base = { age: 6, language: "en", situation: "x", goal: "" };
const scene = (id: number) => ({ id, text: "t", illustration: { emoji: "🙂", caption: "c", tone: 1 } });

describe("story rules", () => {
  it("accepts ages 5–8 only", () => {
    expect(storyInputSchema.safeParse({ ...base, age: 4 }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...base, age: 9 }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...base, age: 8 }).success).toBe(true);
  });
  it("caps situation at 1000 and goal at 300 chars", () => {
    expect(storyInputSchema.safeParse({ ...base, situation: "a".repeat(1001) }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...base, goal: "a".repeat(301) }).success).toBe(false);
  });
  it("requires exactly six scenes", () => {
    const s = (n: number) => ({ title: "T", scenes: Array.from({ length: n }, (_, i) => scene(i + 1)), discussionQuestions: ["a", "b"] });
    expect(generatedStorySchema.safeParse(s(5)).success).toBe(false);
    expect(generatedStorySchema.safeParse(s(6)).success).toBe(true);
  });
  it("accepts 1000-character scenes and rejects 1001", () => {
    const s = (len: number) => ({
      title: "T",
      scenes: [1, 2, 3, 4, 5, 6].map((id) => ({ ...scene(id), text: id === 6 ? "a".repeat(len) : "t" })),
      discussionQuestions: ["a", "b", "c"],
    });
    expect(generatedStorySchema.safeParse(s(1000)).success).toBe(true);
    expect(generatedStorySchema.safeParse(s(1001)).success).toBe(false);
  });
  it("requires 2–4 discussion questions", () => {
    const s = (q: string[]) => ({ title: "T", scenes: [1, 2, 3, 4, 5, 6].map(scene), discussionQuestions: q });
    expect(generatedStorySchema.safeParse(s(["a"])).success).toBe(false);
    expect(generatedStorySchema.safeParse(s(["a", "b", "c", "d", "e"])).success).toBe(false);
  });
});
