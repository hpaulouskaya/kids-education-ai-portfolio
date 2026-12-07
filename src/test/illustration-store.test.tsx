import { Blob as NodeBlob } from "node:buffer";
// jsdom Blobs do not survive fake-indexeddb structured cloning; real browsers store Blobs natively.
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { Scene1IllustrationPreview } from "@/components/Scene1IllustrationPreview";
import { mockStory } from "@/data/mockStory";
import * as store from "@/lib/illustration-store";
import { storyStore } from "@/lib/story-store";
// Signed-in parent: drawing requires a session (M5.6D.3a).
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const blobText = (b: Blob) => String(b.size);

beforeEach(() => {
  sessionStorage.clear();
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("illustration store", () => {
  it("round-trips a Blob with draft, scene and timestamp", async () => {
    const blob = await store.dataUrlToBlob(PNG);
    await store.saveIllustration("d1", 1, blob, 1000);
    const rec = await store.loadIllustration("d1", 1);
    expect(rec?.draftId).toBe("d1");
    expect(rec?.sceneId).toBe(1);
    expect(rec?.createdAt).toBe(1000);
    expect(rec?.blob.type).toBe("image/png");
  });

  it("keeps different drafts separate", async () => {
    await store.saveIllustration("A", 1, new Blob([new Uint8Array([1])]));
    await store.saveIllustration("B", 1, new Blob([new Uint8Array([2, 2])]));
    expect(await blobText((await store.loadIllustration("A", 1))!.blob)).toBe("1");
    expect(await blobText((await store.loadIllustration("B", 1))!.blob)).toBe("2");
    expect(await store.loadIllustration("C", 1)).toBeNull();
  });

  it("regenerating replaces the stored image", async () => {
    await store.saveIllustration("R", 1, new Blob([new Uint8Array([1])]));
    await store.saveIllustration("R", 1, new Blob([new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9, 9])]));
    expect(await blobText((await store.loadIllustration("R", 1))!.blob)).toBe("9");
  });

  it("deletes images older than 7 days only", async () => {
    const now = Date.now();
    await store.saveIllustration("old", 1, new Blob(["x"]), now - store.MAX_AGE_MS - 1000);
    await store.saveIllustration("new", 1, new Blob(["y"]), now - 1000);
    await store.runCleanup(now);
    expect(await store.loadIllustration("old", 1)).toBeNull();
    expect(await store.loadIllustration("new", 1)).not.toBeNull();
  });
});

describe("draft ID", () => {
  it("is stable across reads and changes for a new draft", () => {
    storyStore.setDraft(mockStory);
    const a = storyStore.getDraftId();
    expect(a).toBeTruthy();
    expect(storyStore.getDraftId()).toBe(a); // same after "refresh"
    storyStore.setDraft(mockStory);
    expect(storyStore.getDraftId()).not.toBe(a);
  });
});

describe("Scene1IllustrationPreview", () => {
  it("restores a saved illustration after a page refresh", async () => {
    const generate = vi.fn(async () => ({ ok: true as const, image: PNG, ms: 5, characters: [], direction: "d" }));
    const first = render(<Scene1IllustrationPreview story={mockStory} draftId="refresh" generate={generate} />);
    fireEvent.click(screen.getByRole("button", { name: "Preview scene 1 illustration" }));
    await screen.findByRole("img", { name: /Illustration for scene 1/ });
    first.unmount(); // simulate reload

    render(<Scene1IllustrationPreview story={mockStory} draftId="refresh" generate={generate} />);
    await screen.findByRole("img", { name: /Illustration for scene 1/ });
    expect(screen.getByRole("button", { name: "Try another illustration" })).toBeTruthy();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("keeps the previous image when regeneration fails", async () => {
    await store.saveIllustration("keep", 1, new Blob(["x"], { type: "image/png" }));
    const generate = vi.fn(async () => ({ ok: false as const, error: "Too many requests" }));
    render(<Scene1IllustrationPreview story={mockStory} draftId="keep" generate={generate} />);
    const img = await screen.findByRole("img", { name: /Illustration for scene 1/ });
    const src = img.getAttribute("src");
    fireEvent.click(screen.getByRole("button", { name: "Try another illustration" }));
    await screen.findByText("Too many requests");
    expect(screen.getByRole("img", { name: /Illustration for scene 1/ }).getAttribute("src")).toBe(src);
  });

  it("still shows the image and a notice when storage fails", async () => {
    const spy = vi.spyOn(store, "saveIllustration").mockRejectedValue(new Error("quota"));
    const generate = vi.fn(async () => ({ ok: true as const, image: PNG, ms: 5, characters: [], direction: "d" }));
    render(<Scene1IllustrationPreview story={mockStory} draftId="fail" generate={generate} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Preview scene 1 illustration" })); });
    const img = await screen.findByRole("img", { name: /Illustration for scene 1/ });
    expect(img.getAttribute("src")).toBe(PNG);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/may disappear after a refresh/));
    spy.mockRestore();
  });
});
