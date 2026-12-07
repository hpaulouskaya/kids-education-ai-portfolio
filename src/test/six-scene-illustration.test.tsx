import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SceneIllustrationPreview } from "@/components/SceneIllustrationPreview";
import { mockStory } from "@/data/mockStory";
import { illustrationInputSchema, type IllustrationInput, type IllustrationResult } from "@/lib/illustration-schema";
import * as store from "@/lib/illustration-store";
// Signed-in parent: drawing requires a session (M5.6D.3a).
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const REF = "data:image/jpeg;base64,cmVm";
const CHARS = [{ name: "Asya", approximateAge: "6", hairstyle: "braids", hairColor: "brown", clothing: "yellow shirt", distinctiveDetail: "glasses" }];
const ok = () => ({ ok: true as const, image: PNG, ms: 5, characters: CHARS, direction: "d" });
const base = { title: "T", childAge: 6, scenes: ["1", "2", "3", "4", "5", "6"], caption: "c", tone: 2 as const };

beforeEach(() => {
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
  vi.spyOn(store, "blobToJpegDataUrl").mockResolvedValue(REF);
});

describe("six-scene schema", () => {
  it("accepts scene indices 0–5", () => {
    for (let i = 0; i <= 5; i++)
      expect(illustrationInputSchema.safeParse({ ...base, sceneIndex: i, ...(i ? { referenceImage: REF } : {}) }).success).toBe(true);
  });
  it("rejects indices outside 0–5", () => {
    for (const i of [-1, 6, 1.5]) expect(illustrationInputSchema.safeParse({ ...base, sceneIndex: i, referenceImage: REF }).success).toBe(false);
  });
  it("requires a reference for scenes 2–6", () => {
    for (let i = 1; i <= 5; i++) expect(illustrationInputSchema.safeParse({ ...base, sceneIndex: i }).success).toBe(false);
  });
});

describe("six-scene preview", () => {
  it("scene 4 uses scene 1 as reference and reuses its characters", async () => {
    await store.saveIllustration("s4", 1, await store.dataUrlToBlob(PNG), 1000, { characters: CHARS });
    const generate = vi.fn(async (_a: { data: IllustrationInput }) => ok());
    render(<SceneIllustrationPreview story={mockStory} draftId="s4" generate={generate} sceneIndex={3} />);
    const btn = await screen.findByRole("button", { name: "Preview scene 4 illustration" });
    await waitFor(() => expect(btn).toBeEnabled());
    await act(async () => { fireEvent.click(btn); });
    await screen.findByRole("img", { name: /Illustration for scene 4/ });
    const d = generate.mock.calls[0]![0].data;
    expect(d.sceneIndex).toBe(3);
    expect(d.referenceImage).toBe(REF);
    expect(d.characters).toEqual(CHARS);
    expect((await store.loadIllustration("s4", 4))?.meta?.refCreatedAt).toBe(1000);
  });

  it("scene 1 redraw marks scenes 2–6 outdated but keeps their images", async () => {
    await store.saveIllustration("st", 1, await store.dataUrlToBlob(PNG), 3000, { characters: CHARS });
    for (let s = 2; s <= 6; s++) await store.saveIllustration("st", s, await store.dataUrlToBlob(PNG), 2000, { refCreatedAt: 1000 });
    render(<>{[1, 2, 3, 4, 5].map((i) => <SceneIllustrationPreview key={i} story={mockStory} draftId="st" generate={vi.fn()} sceneIndex={i} />)}</>);
    await waitFor(() => expect(screen.getAllByText(/Scene 1 was redrawn after this picture/)).toHaveLength(5));
    for (let s = 2; s <= 6; s++) expect(screen.getByRole("img", { name: new RegExp(`Illustration for scene ${s}`) })).toBeTruthy();
  });

  it("failed regeneration of scene 5 keeps the previous picture", async () => {
    await store.saveIllustration("f5", 1, await store.dataUrlToBlob(PNG), 1000);
    await store.saveIllustration("f5", 5, await store.dataUrlToBlob(PNG), 2000, { refCreatedAt: 1000 });
    const generate = vi.fn(async () => ({ ok: false as const, error: "Too many requests" }));
    render(<SceneIllustrationPreview story={mockStory} draftId="f5" generate={generate} sceneIndex={4} />);
    const img = await screen.findByRole("img", { name: /Illustration for scene 5/ });
    const src = img.getAttribute("src");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try another illustration" })); });
    await screen.findByText("Too many requests");
    expect(screen.getByRole("img", { name: /Illustration for scene 5/ }).getAttribute("src")).toBe(src);
  });

  it("all six illustrations survive a remount", async () => {
    for (let s = 1; s <= 6; s++) await store.saveIllustration("all", s, await store.dataUrlToBlob(PNG), 1000 + s, s > 1 ? { refCreatedAt: 1001 } : undefined);
    render(<>{[0, 1, 2, 3, 4, 5].map((i) => <SceneIllustrationPreview key={i} story={mockStory} draftId="all" generate={vi.fn()} sceneIndex={i} />)}</>);
    for (let s = 1; s <= 6; s++) expect(await screen.findByRole("img", { name: new RegExp(`Illustration for scene ${s}`) })).toBeTruthy();
    expect(screen.queryByText(/redrawn/)).toBeNull();
  });

  it("changing drafts never shows the previous draft's picture", async () => {
    await store.saveIllustration("old", 1, await store.dataUrlToBlob(PNG), 1000);
    const { rerender } = render(<SceneIllustrationPreview story={mockStory} draftId="old" generate={vi.fn()} sceneIndex={0} />);
    await screen.findByRole("img", { name: /Illustration for scene 1/ });
    rerender(<SceneIllustrationPreview story={mockStory} draftId="new" generate={vi.fn()} sceneIndex={0} />);
    expect(screen.queryByRole("img")).toBeNull(); // same render, before any effect
  });

  it("an in-flight result is not shown after the draft changes", async () => {
    let resolve!: (r: IllustrationResult) => void;
    const generate = vi.fn(() => new Promise<IllustrationResult>((r) => (resolve = r)));
    const { rerender } = render(<SceneIllustrationPreview story={mockStory} draftId="a" generate={generate} sceneIndex={0} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Preview scene 1 illustration" })); });
    rerender(<SceneIllustrationPreview story={mockStory} draftId="b" generate={generate} sceneIndex={0} />);
    await act(async () => { resolve(ok()); });
    expect(screen.queryByRole("img")).toBeNull();
    expect(await store.loadIllustration("b", 1)).toBeNull();
  });
});
