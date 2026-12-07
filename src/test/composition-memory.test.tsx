import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SceneIllustrationPreview } from "@/components/SceneIllustrationPreview";
import { mockStory } from "@/data/mockStory";
import { planScene } from "@/lib/illustration-ai.server";
import { illustrationInputSchema, type IllustrationInput } from "@/lib/illustration-schema";
import * as store from "@/lib/illustration-store";
// Signed-in parent: drawing requires a session (M5.6D.3a).
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const REF = "data:image/jpeg;base64,cmVm";
const CH = { name: "Asya", approximateAge: "6", hairstyle: "bob", hairColor: "brown", clothing: "teal overalls", distinctiveDetail: "clip" };
const base = { title: "T", childAge: 6, scenes: ["1", "2", "3", "4", "5", "6"], caption: "c", tone: 2 as const, referenceImage: REF, sceneIndex: 2 };
const blob = () => store.dataUrlToBlob(PNG);

beforeEach(() => {
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:t/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
  vi.spyOn(store, "blobToJpegDataUrl").mockResolvedValue(REF);
});
afterEach(() => vi.restoreAllMocks());

async function draw(draftId: string, sceneIndex: number, generate: any) {
  render(<SceneIllustrationPreview story={mockStory} draftId={draftId} generate={generate} sceneIndex={sceneIndex} />);
  const btn = await screen.findByRole("button", { name: new RegExp(`scene ${sceneIndex + 1}|Try another`) });
  await waitFor(() => expect(btn).toBeEnabled());
  await act(async () => { fireEvent.click(btn); });
}

describe("composition memory schema", () => {
  it("accepts input with and without previousDirection", () => {
    expect(illustrationInputSchema.safeParse(base).success).toBe(true);
    expect(illustrationInputSchema.safeParse({ ...base, previousDirection: "CAMERA: close-up" }).success).toBe(true);
  });
  it("rejects previousDirection over 2000 characters", () => {
    expect(illustrationInputSchema.safeParse({ ...base, previousDirection: "x".repeat(2001) }).success).toBe(false);
  });
});

describe("planScene with composition memory", () => {
  async function bodyFor(extra: object) {
    let body: any;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ output_text: JSON.stringify({ characters: [CH], direction: "d" }) }));
    });
    await planScene(illustrationInputSchema.parse({ ...base, characters: [CH], ...extra }), "k");
    return body.input[0].content as string;
  }
  it("includes the previous staging when given", async () => {
    const c = await bodyFor({ previousDirection: "CAMERA: close-up, slightly above" });
    expect(c).toContain("PREVIOUS SCENE STAGING (scene 2");
    expect(c).toContain("CAMERA: close-up, slightly above");
    expect(c).toContain("COMPOSITION MEMORY");
  });
  it("is unchanged when absent", async () => {
    const c = await bodyFor({});
    expect(c).not.toContain("PREVIOUS SCENE STAGING");
    expect(c).not.toContain("COMPOSITION MEMORY");
  });
});

describe("composition memory in the preview", () => {
  it("saves the direction only after a successful drawing", async () => {
    await store.saveIllustration("ok", 1, await blob(), 1000, { characters: [CH] });
    const gen = vi.fn(async () => ({ ok: true as const, image: PNG, ms: 1, characters: [CH], direction: "CAMERA: wide" }));
    await draw("ok", 2, gen);
    await screen.findByRole("img", { name: /scene 3/ });
    expect((await store.loadIllustration("ok", 3))?.meta?.direction).toBe("CAMERA: wide");
  });

  it("a failed drawing does not save the attempted direction and keeps the old picture", async () => {
    await store.saveIllustration("fail", 1, await blob(), 1000, { characters: [CH] });
    await store.saveIllustration("fail", 3, await blob(), 2000, { refCreatedAt: 1000, direction: "old" });
    const gen = vi.fn(async () => ({ ok: false as const, error: "Too many requests" }));
    await draw("fail", 2, gen);
    await screen.findByText("Too many requests");
    expect((await store.loadIllustration("fail", 3))?.meta?.direction).toBe("old");
  });

  it("passes the previous current scene's direction", async () => {
    await store.saveIllustration("p", 1, await blob(), 1000, { characters: [CH], direction: "S1" });
    await store.saveIllustration("p", 3, await blob(), 2000, { refCreatedAt: 1000, direction: "S3 staging" });
    const gen = vi.fn(async (_a: { data: IllustrationInput }) => ({ ok: true as const, image: PNG, ms: 1, characters: [CH], direction: "S4" }));
    await draw("p", 3, gen);
    await waitFor(() => expect(gen).toHaveBeenCalled());
    expect(gen.mock.calls[0]![0].data.previousDirection).toBe("S3 staging");
  });

  it("scene 2 uses scene 1's direction", async () => {
    await store.saveIllustration("s2", 1, await blob(), 1000, { characters: [CH], direction: "S1 staging" });
    const gen = vi.fn(async (_a: { data: IllustrationInput }) => ({ ok: true as const, image: PNG, ms: 1, characters: [CH], direction: "S2" }));
    await draw("s2", 1, gen);
    await waitFor(() => expect(gen).toHaveBeenCalled());
    expect(gen.mock.calls[0]![0].data.previousDirection).toBe("S1 staging");
  });

  it("ignores a missing previous scene", async () => {
    await store.saveIllustration("m", 1, await blob(), 1000, { characters: [CH], direction: "S1" });
    const gen = vi.fn(async (_a: { data: IllustrationInput }) => ({ ok: true as const, image: PNG, ms: 1, characters: [CH], direction: "S5" }));
    await draw("m", 4, gen);
    await waitFor(() => expect(gen).toHaveBeenCalled());
    expect(gen.mock.calls[0]![0].data.previousDirection).toBeUndefined();
  });

  it("ignores an outdated previous scene after scene 1 was redrawn", async () => {
    await store.saveIllustration("o", 1, await blob(), 3000, { characters: [CH], direction: "new S1" });
    await store.saveIllustration("o", 3, await blob(), 2000, { refCreatedAt: 1000, direction: "stale S3" });
    const gen = vi.fn(async (_a: { data: IllustrationInput }) => ({ ok: true as const, image: PNG, ms: 1, characters: [CH], direction: "S4" }));
    await draw("o", 3, gen);
    await waitFor(() => expect(gen).toHaveBeenCalled());
    expect(gen.mock.calls[0]![0].data.previousDirection).toBeUndefined();
  });
});
