import { Blob as NodeBlob } from "node:buffer";
// jsdom Blobs do not survive fake-indexeddb structured cloning; real browsers store Blobs natively.
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockStory } from "@/data/mockStory";
import { saveIllustration } from "@/lib/illustration-store";
import { storyStore } from "@/lib/story-store";
import { routeTree } from "@/routeTree.gen";

const pngBlob = (marker: number) => new Blob([new Uint8Array(marker)], { type: "image/png" });

beforeEach(() => {
  sessionStorage.clear();
  globalThis.URL.createObjectURL = vi.fn((b: Blob) => `blob:test/${b.size}`);
  globalThis.URL.revokeObjectURL = vi.fn();
});

function approveDraft() {
  storyStore.setDraft(mockStory);
  storyStore.approveDraft();
  return storyStore.getDraftId()!;
}

async function renderReader() {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/story"] }),
    context: { queryClient: new QueryClient() },
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

async function renderReview() {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/review"] }),
    context: { queryClient: new QueryClient() },
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

const imgIn = (el: HTMLElement) => el.querySelector("img");
const caption = (i: number) => mockStory.scenes[i]!.illustration.caption;
const sceneCard = async (i: number) => screen.findByRole("img", { name: `Illustration: ${caption(i)}` });
const sceneImg = async (i: number) => screen.findByAltText(caption(i));

describe("StoryReader illustrations", () => {
  it("shows the saved illustration for the current scene", async () => {
    const draftId = approveDraft();
    await saveIllustration(draftId, 1, pngBlob(11));
    await renderReader();
    const img = await sceneImg(0);
    expect(img.getAttribute("src")).toBe("blob:test/11");
  });

  it("uses the emoji fallback when a scene has no saved illustration", async () => {
    approveDraft();
    await renderReader();
    const card = await sceneCard(0);
    expect(imgIn(card)).toBeNull();
    expect(card.textContent).toContain(mockStory.scenes[0]!.illustration.emoji);
  });

  it("shows each scene's own illustration when switching scenes", async () => {
    const draftId = approveDraft();
    await saveIllustration(draftId, 1, pngBlob(1));
    await saveIllustration(draftId, 2, pngBlob(22));
    await renderReader();
    expect((await sceneImg(0)).getAttribute("src")).toBe("blob:test/1");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect((await sceneImg(1)).getAttribute("src")).toBe("blob:test/22");
    // scene 1's image is gone, not briefly reused
    expect(screen.queryByAltText(caption(0))).toBeNull();
  });

  it("never shows illustrations from a different draft", async () => {
    await saveIllustration("other-draft", 1, pngBlob(99));
    approveDraft(); // current draft has no illustrations
    await renderReader();
    const card = await sceneCard(0);
    expect(imgIn(card)).toBeNull();
  });

  it("keeps showing the illustration after a remount (refresh)", async () => {
    const draftId = approveDraft();
    await saveIllustration(draftId, 1, pngBlob(7));
    const first = await renderReader();
    await sceneCard(0);
    first.unmount();

    await renderReader();
    expect((await sceneImg(0)).getAttribute("src")).toBe("blob:test/7");
  });

  it("keeps navigation and the questions page working", async () => {
    approveDraft();
    await renderReader();
    await sceneCard(0);
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty("disabled", true);
    for (let i = 0; i < mockStory.scenes.length; i++) {
      fireEvent.click(screen.getByRole("button", { name: i === mockStory.scenes.length - 1 ? "Questions" : "Next" }));
    }
    expect(await screen.findByText("Talk about it together")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await sceneCard(5)).toBeTruthy();
  });

  it("still requires an approved story", async () => {
    storyStore.setDraft(mockStory); // draft exists but is not approved
    await renderReader();
    expect(await screen.findByText("No approved story yet")).toBeTruthy();
  });

  it("has no sharing controls in the local draft Reader", async () => {
    approveDraft();
    await renderReader();
    await sceneCard(0);
    expect(screen.queryByText(/Share this story|Sharing is on|Поделиться историей|Доступ по ссылке открыт/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Share story|Поделиться/ })).toBeNull();
  });

  it("has no sharing controls in Parent Review", async () => {
    storyStore.setDraft(mockStory);
    await renderReview();
    expect(await screen.findByRole("heading", { name: mockStory.title })).toBeTruthy();
    expect(screen.queryByText(/Share this story|Sharing is on|Поделиться историей|Доступ по ссылке открыт/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Share story|Поделиться/ })).toBeNull();
  });
});
