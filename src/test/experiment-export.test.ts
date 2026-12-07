import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { buildExperimentExport } from "@/components/ExperimentExport";
import { mockStory } from "@/data/mockStory";
import * as store from "@/lib/illustration-store";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const CHARS = [{ name: "Asya", approximateAge: "6", hairstyle: "braids", hairColor: "brown", clothing: "yellow shirt", distinctiveDetail: "glasses" }];

describe("experiment export", () => {
  it("includes the story, scene 1 picture and characters", async () => {
    await store.saveIllustration("ex", 1, await store.dataUrlToBlob(PNG), 1234, { characters: CHARS });
    const d = await buildExperimentExport(mockStory, "ex");
    expect(d.story.scenes).toHaveLength(6);
    expect(d.story.scenes[0]!.text).toBe(mockStory.scenes[0]!.text);
    expect(d.characters).toEqual(CHARS);
    expect(d.scene1.createdAt).toBe(1234);
    expect(d.scene1.imageDataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });
  it("refuses when scene 1 is missing", async () => {
    await expect(buildExperimentExport(mockStory, "none")).rejects.toThrow(/Scene 1/);
  });
  it("refuses when character descriptions are missing", async () => {
    await store.saveIllustration("nochars", 1, await store.dataUrlToBlob(PNG), 1);
    await expect(buildExperimentExport(mockStory, "nochars")).rejects.toThrow(/character/);
  });
});
