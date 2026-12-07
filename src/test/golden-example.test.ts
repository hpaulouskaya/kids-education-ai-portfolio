import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exampleImageFor, exampleSceneImages, goldenExampleStory as s } from "@/data/goldenExampleStory";
import { generatedStorySchema } from "@/lib/story-schema";

// Fingerprint of the founder-approved story as it was copied (title, age, language, scenes, questions).
const APPROVED = "c08fa9296195b2f5b8a531ce93f9b518da0859000f14968dca9d522fee17f267";
// Byte sizes of the six approved pictures as they were copied.
const SIZES = [186116, 61692, 74700, 72072, 61396, 52882];
const file = (n: number) => `src/assets/example/example-scene-${n}.webp`;

describe("built-in example story", () => {
  it("is the approved English story for age 6 with six scenes and three questions", () => {
    expect(generatedStorySchema.safeParse(s).success).toBe(true);
    expect(s).toMatchObject({ title: "Poppy’s Patchwork Kite", language: "en", childAge: 6 });
    expect(s.scenes.map((sc) => sc.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(s.discussionQuestions).toHaveLength(3);
  });
  it("keeps the approved wording unchanged", () => {
    expect(createHash("sha256").update(JSON.stringify(s)).digest("hex")).toBe(APPROVED);
  });
  it("has one permanent WebP picture per scene, unchanged from the approved files", () => {
    for (let n = 1; n <= 6; n++) {
      const bytes = readFileSync(file(n));
      expect(bytes.subarray(0, 4).toString("latin1")).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP");
      expect(statSync(file(n)).size).toBe(SIZES[n - 1]);
      expect(exampleSceneImages[n]).toMatch(new RegExp(`example-scene-${n}\\b.*\\.webp$`));
    }
    expect(Object.keys(exampleSceneImages)).toHaveLength(6);
  });
  it("gives pictures only to the example itself", () => {
    expect(exampleImageFor(s, 3)).toBe(exampleSceneImages[3]);
    expect(exampleImageFor(s, 7)).toBeNull();
    expect(exampleImageFor({ title: "Тайна трёх помощников" }, 1)).toBeNull();
  });
  it("carries no account, story, storage or link identifiers", () => {
    const src = readFileSync("src/data/goldenExampleStory.ts", "utf8");
    expect(src).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(src).not.toMatch(/https?:|story-images|token|supabase|\/s\//i);
  });
});
