import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { DISCOVER_SYSTEM, SYSTEM } from "@/lib/story-ai.server";
import { generatedStorySchema } from "@/lib/story-schema";

describe("Discover visual storytelling (Phase G)", () => {
  it("has the visual-storytelling section instead of DRAWABLE SCENES", () => {
    expect(DISCOVER_SYSTEM).toContain("VISUAL STORYTELLING ACROSS SCENES");
    expect(DISCOVER_SYSTEM).toContain("one connected visual sequence");
    expect(DISCOVER_SYSTEM).not.toContain("DRAWABLE SCENES");
  });
  it("keeps safeguards against forced locations and fantasy", () => {
    expect(DISCOVER_SYSTEM).toContain("a new setting only when the story naturally goes there");
    expect(DISCOVER_SYSTEM).toContain("Do not add fantasy, extra characters, objects or locations just to make pictures look different");
    expect(DISCOVER_SYSTEM).toContain("A story about observing one object in one place is fine");
    expect(DISCOVER_SYSTEM).toContain("move to another location only when the discovery naturally leads there");
  });
  it("adds the Discover-only quality check", () => {
    expect(DISCOVER_SYSTEM).toContain("Would the six illustrations based on these captions show meaningfully different visual moments");
    expect(SYSTEM).not.toContain("VISUAL STORYTELLING ACROSS SCENES");
  });
  it("leaves the Social-Emotional prompt byte-identical", () => {
    expect(createHash("sha256").update(SYSTEM).digest("hex")).toBe("d2c819ed14e218f78c8b670fc5d5e8f3cc99c4baa865d837719283110d5e6c07");
  });
  it("caption schema limit is unchanged (80 chars)", () => {
    const scene = (id: number, caption: string) => ({ id, text: "t", illustration: { emoji: "🧊", caption, tone: 1 } });
    const story = (c: string) => ({ title: "T", scenes: [1, 2, 3, 4, 5, 6].map((i) => scene(i, c)), discussionQuestions: ["a", "b", "c"] });
    expect(generatedStorySchema.safeParse(story("Варя ловит каплю ладонью")).success).toBe(true);
    expect(generatedStorySchema.safeParse(story("x".repeat(81))).success).toBe(false);
  });
});
