import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImagePrompt, planScene } from "@/lib/illustration-ai.server";
import { illustrationInputSchema } from "@/lib/illustration-schema";

const ch = { name: "Asya", approximateAge: "6", hairstyle: "bob", hairColor: "black", clothing: "yellow raincoat", distinctiveDetail: "red boots" };
const data = illustrationInputSchema.parse({
  title: "T", childAge: 6, scenes: ["a", "b"], caption: "c", tone: 1, sceneIndex: 1,
  characters: [ch], referenceImage: "data:image/jpeg;base64,AA==",
});

afterEach(() => vi.restoreAllMocks());

describe("illustration staging", () => {
  it("planner instructions ask for staging and progression from the previous scene", async () => {
    let body: any;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ output_text: JSON.stringify({ characters: [ch], direction: "d" }) }));
    });
    await planScene(data, "k");
    const ins: string = body.instructions;
    expect(ins).toContain("SCENE STAGING AND NARRATIVE PROGRESSION");
    expect(ins).toContain("previous scene");
    for (const l of ["CAMERA: (always)", "FOCUS: (always)", "MUST SHOW: (always)", "SETTING: (always)", "FOREGROUND / MIDGROUND / BACKGROUND: (only when", "CHARACTERS: (when", "DIFFERENT FROM PREVIOUS: (when"]) expect(ins).toContain(l);
    expect(ins).toContain("visual evidence that makes its educational or emotional meaning understandable");
    expect(ins).toContain("not for variety");
    expect(ins).toContain("No angle is the default");
    expect(ins).not.toMatch(/over[- ]the[- ]shoulder/i);
    expect(ins).toContain("Never invent actions, objects or events to create variety");
    for (const s of [
      "Include a supporting character only when the specific story moment visually needs them.",
      "rather than defaulting to two people side by side facing the viewer",
      "profile views, back views, partial figures, or hands-only framing are acceptable",
      "Preserve recognizable character details whenever visible.",
      "Story accuracy and meaningful continuity always take priority over composition variety.",
    ]) expect(ins).toContain(s);
    expect(body.text.format.schema.required).toEqual(["characters", "direction"]);
  });

  it("image prompt follows the direction for staging, not the reference", () => {
    const p = buildImagePrompt(data, [ch], "d");
    expect(p).toContain("must NOT determine the camera angle, character poses, scene composition or background arrangement");
    expect(p).toContain("follow the staging in VISUAL DIRECTION; keep the main character clearly visible.");
    expect(p).not.toContain("large and clearly visible");
  });
});
