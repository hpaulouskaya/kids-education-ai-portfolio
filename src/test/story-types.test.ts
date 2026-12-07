import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { storyInputSchema, generatedStorySchema } from "@/lib/story-schema";
import { DISCOVER_SYSTEM, SYSTEM, systemFor, userMessageFor } from "@/lib/story-ai.server";

const base = { age: 6, language: "ru", situation: "Почему идёт дождь?", goal: "" };
const scene = (id: number) => ({ id, text: "t", illustration: { emoji: "🌧️", caption: "c", tone: 1 } });

describe("story types", () => {
  it("defaults storyType to social", () => {
    expect(storyInputSchema.parse(base).storyType).toBe("social");
  });
  it("accepts discover", () => {
    expect(storyInputSchema.parse({ ...base, storyType: "discover" }).storyType).toBe("discover");
  });
  it("rejects unknown story types", () => {
    expect(storyInputSchema.safeParse({ ...base, storyType: "science" }).success).toBe(false);
  });
  it("social uses the original, unchanged prompt", () => {
    expect(systemFor("social")).toBe(SYSTEM);
    expect(createHash("sha256").update(SYSTEM).digest("hex")).toBe("d2c819ed14e218f78c8b670fc5d5e8f3cc99c4baa865d837719283110d5e6c07");
    expect(userMessageFor(storyInputSchema.parse(base))).toContain("Situation (from parent): Почему идёт дождь?");
  });
  it("discover uses DISCOVER_SYSTEM", () => {
    expect(systemFor("discover")).toBe(DISCOVER_SYSTEM);
    expect(DISCOVER_SYSTEM).not.toBe(SYSTEM);
    expect(userMessageFor(storyInputSchema.parse({ ...base, storyType: "discover" }))).toContain("Topic or question (from parent)");
  });
  it("both types share the same six-scene output schema", () => {
    const story = { title: "T", scenes: [1, 2, 3, 4, 5, 6].map(scene), discussionQuestions: ["a", "b", "c"] };
    expect(generatedStorySchema.safeParse(story).success).toBe(true);
  });
});
