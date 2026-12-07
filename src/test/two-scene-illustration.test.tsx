import { Blob as NodeBlob } from "node:buffer";
// jsdom Blobs do not survive fake-indexeddb structured cloning; real browsers store Blobs natively.
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SceneIllustrationPreview } from "@/components/SceneIllustrationPreview";
import { mockStory } from "@/data/mockStory";
import { illustrationInputSchema, type IllustrationInput } from "@/lib/illustration-schema";
import * as store from "@/lib/illustration-store";
// Signed-in parent: drawing requires a session (M5.6D.3a).
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const CHARS = [
  { name: "Asya", approximateAge: "6", hairstyle: "Two short braids", hairColor: "Dark brown", clothing: "Yellow T-shirt, blue overalls", distinctiveDetail: "Round purple glasses" },
  { name: "Vera", approximateAge: "6", hairstyle: "Chin-length bob", hairColor: "Light brown", clothing: "Green T-shirt, orange trousers", distinctiveDetail: "Blue star hair clip" },
];
const ok = (image = PNG) => ({ ok: true as const, image, ms: 5, characters: CHARS, direction: "d" });

beforeEach(() => {
  sessionStorage.clear();
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
  vi.spyOn(store, "blobToJpegDataUrl").mockResolvedValue("data:image/jpeg;base64,cmVm");
});

describe("illustration input schema", () => {
  const base = { title: "T", childAge: 6, scenes: ["s1", "s2"], caption: "c", tone: 2 as const };

  it("accepts 1000-character scene text and rejects 1001", () => {
    expect(illustrationInputSchema.safeParse({ ...base, scenes: ["a".repeat(1000)] }).success).toBe(true);
    expect(illustrationInputSchema.safeParse({ ...base, scenes: ["a".repeat(1001)] }).success).toBe(false);
  });

  it("rejects scene 2 without a reference image", () => {
    expect(illustrationInputSchema.safeParse({ ...base, sceneIndex: 1 }).success).toBe(false);
  });

  it("accepts scene 2 with a reference image", () => {
    expect(illustrationInputSchema.safeParse({ ...base, sceneIndex: 1, referenceImage: "data:image/jpeg;base64,cmVm" }).success).toBe(true);
  });

  it("defaults to scene 1 without a reference", () => {
    const r = illustrationInputSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.sceneIndex).toBe(0);
  });
});

describe("illustration store metadata", () => {
  it("round-trips the character sheet and reference timestamp", async () => {
    await store.saveIllustration("d", 1, new Blob([new Uint8Array([1])]), 1000, { characters: CHARS });
    await store.saveIllustration("d", 2, new Blob([new Uint8Array([2])]), 2000, { characters: CHARS, refCreatedAt: 1000 });
    const s1 = await store.loadIllustration("d", 1);
    const s2 = await store.loadIllustration("d", 2);
    expect(s1?.meta?.characters).toEqual(CHARS);
    expect(s2?.meta?.refCreatedAt).toBe(1000);
  });

  it("regenerating scene 1 keeps scene 2's image", async () => {
    await store.saveIllustration("d", 1, new Blob([new Uint8Array([1])]), 1000);
    await store.saveIllustration("d", 2, new Blob([new Uint8Array([2])]), 2000, { refCreatedAt: 1000 });
    await store.saveIllustration("d", 1, new Blob([new Uint8Array([3])]), 3000); // redraw scene 1
    expect((await store.loadIllustration("d", 2))?.blob.size).toBe(1);
    expect((await store.loadIllustration("d", 1))?.createdAt).toBe(3000);
  });
});

describe("two-scene preview", () => {
  it("blocks scene 2 until scene 1 has a picture", async () => {
    render(<SceneIllustrationPreview story={mockStory} draftId="fresh" generate={vi.fn()} sceneIndex={1} />);
    await screen.findByText("Draw scene 1 first.");
    expect(screen.getByRole("button", { name: "Preview scene 2 illustration" })).toBeDisabled();
  });

  it("sends scene 1's picture and character sheet when drawing scene 2", async () => {
    await store.saveIllustration("d2", 1, await store.dataUrlToBlob(PNG), 1000, { characters: CHARS });
    const generate = vi.fn(async (_args: { data: IllustrationInput }) => ok());
    render(<SceneIllustrationPreview story={mockStory} draftId="d2" generate={generate} sceneIndex={1} />);
    const btn = await screen.findByRole("button", { name: "Preview scene 2 illustration" });
    await waitFor(() => expect(btn).toBeEnabled());
    await act(async () => { fireEvent.click(btn); });
    await screen.findByRole("img", { name: /Illustration for scene 2/ });
    const data = generate.mock.calls[0]![0].data;
    expect(data.sceneIndex).toBe(1);
    expect(data.referenceImage).toBe("data:image/jpeg;base64,cmVm");
    expect(data.characters).toEqual(CHARS);
  });

  it("keeps the old scene 2 image when generation fails", async () => {
    await store.saveIllustration("d3", 1, await store.dataUrlToBlob(PNG), 1000, { characters: CHARS });
    await store.saveIllustration("d3", 2, await store.dataUrlToBlob(PNG), 2000, { refCreatedAt: 1000 });
    const generate = vi.fn(async () => ({ ok: false as const, error: "Too many requests" }));
    render(<SceneIllustrationPreview story={mockStory} draftId="d3" generate={generate} sceneIndex={1} />);
    const img = await screen.findByRole("img", { name: /Illustration for scene 2/ });
    const src = img.getAttribute("src");
    fireEvent.click(screen.getByRole("button", { name: "Try another illustration" }));
    await screen.findByText("Too many requests");
    expect(screen.getByRole("img", { name: /Illustration for scene 2/ }).getAttribute("src")).toBe(src);
  });

  it("marks scene 2 as outdated after scene 1 was redrawn", async () => {
    await store.saveIllustration("d4", 1, await store.dataUrlToBlob(PNG), 3000, { characters: CHARS });
    await store.saveIllustration("d4", 2, await store.dataUrlToBlob(PNG), 2000, { refCreatedAt: 1000 });
    render(<SceneIllustrationPreview story={mockStory} draftId="d4" generate={vi.fn()} sceneIndex={1} />);
    await screen.findByText(/Scene 1 was redrawn after this picture/);
    expect(screen.getByRole("img", { name: /Illustration for scene 2/ })).toBeTruthy();
  });

  it("both scenes survive a remount (refresh)", async () => {
    await store.saveIllustration("d5", 1, await store.dataUrlToBlob(PNG), 1000, { characters: CHARS });
    await store.saveIllustration("d5", 2, await store.dataUrlToBlob(PNG), 2000, { refCreatedAt: 1000 });
    render(
      <>
        <SceneIllustrationPreview story={mockStory} draftId="d5" generate={vi.fn()} sceneIndex={0} />
        <SceneIllustrationPreview story={mockStory} draftId="d5" generate={vi.fn()} sceneIndex={1} />
      </>,
    );
    expect(await screen.findByRole("img", { name: /Illustration for scene 1/ })).toBeTruthy();
    expect(await screen.findByRole("img", { name: /Illustration for scene 2/ })).toBeTruthy();
  });
});
