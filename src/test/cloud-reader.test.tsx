import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockStory } from "@/data/mockStory";

const m = vi.hoisted(() => ({ fetch: vi.fn(), list: vi.fn(), download: vi.fn(), save: vi.fn(), shareStatus: vi.fn(), shareCreate: vi.fn(), shareRevoke: vi.fn() }));
vi.mock("@/lib/cloud-read", () => ({ fetchCloudStory: m.fetch, listSceneImages: m.list, downloadSceneImage: m.download }));
vi.mock("@/lib/cloud-save", () => ({ saveApprovedStory: m.save, getCloudStatus: m.save }));
vi.mock("@/lib/share.functions", () => ({ getShareStatus: m.shareStatus, createShare: m.shareCreate, revokeShare: m.shareRevoke }));

import { CloudStoryGate } from "@/components/CloudStoryReader";
import { storyStore } from "@/lib/story-store";

function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; }
const ok = (title = mockStory.title) => ({ kind: "ok", story: { ...mockStory, title }, storyType: "social" });
const blob = (n: number) => new Blob([new Uint8Array(n)]);
const cap = (i: number) => mockStory.scenes[i]!.illustration.caption;

let el: { userId: string | null; storyId: string } = { userId: "A", storyId: "s1" };
const subs = new Set<() => void>();
function Host() {
  const v = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => el);
  return <CloudStoryGate userId={v.userId} storyId={v.storyId} />;
}
async function mount(props = el) {
  el = props;
  const router = createRouter({ routeTree: createRootRoute({ component: Host }), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  return render(<RouterProvider router={router} />);
}
async function change(p: Partial<typeof el>) { el = { ...el, ...p }; await act(async () => { subs.forEach((f) => f()); }); }

let created: string[] = []; let revoked: string[] = [];
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear(); created = []; revoked = [];
  let n = 0;
  URL.createObjectURL = vi.fn(() => { const u = `blob:${++n}`; created.push(u); return u; });
  URL.revokeObjectURL = vi.fn((u: string) => { revoked.push(u); });
  m.list.mockResolvedValue([]);
  m.shareStatus.mockResolvedValue({ status: "unavailable" });
});

describe("cloud Reader", () => {
  it("shows all scenes and questions in order with pictures in the right scenes", async () => {
    m.fetch.mockResolvedValue(ok());
    m.list.mockResolvedValue([1, 2, 3, 4, 5, 6]);
    m.download.mockImplementation(async (_u: string, _s: string, n: number) => blob(n));
    await mount({ userId: "A", storyId: "s1" });
    for (let i = 0; i < 6; i++) {
      expect(await screen.findByText(mockStory.scenes[i]!.text)).toBeTruthy();
      expect(await screen.findByAltText(cap(i))).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: i === 5 ? "Questions" : "Next" }));
    }
    for (const q of mockStory.discussionQuestions) expect(screen.getByText(q)).toBeTruthy();
  });

  it("uses fallbacks for scenes without pictures (nonconsecutive)", async () => {
    m.fetch.mockResolvedValue(ok());
    m.list.mockResolvedValue([2]);
    m.download.mockResolvedValue(blob(1));
    await mount({ userId: "A", storyId: "s1" });
    await screen.findByText(mockStory.scenes[0]!.text);
    expect(screen.queryByAltText(cap(0))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByAltText(cap(1))).toBeTruthy();
    expect(m.download).toHaveBeenCalledTimes(1);
  });

  it("shows a notice (not silence) when the picture list fails", async () => {
    m.fetch.mockResolvedValue(ok());
    m.list.mockRejectedValue(new Error("x"));
    await mount({ userId: "A", storyId: "s1" });
    expect(await screen.findByText("Some pictures couldn't load.")).toBeTruthy();
    expect(screen.getByText(mockStory.scenes[0]!.text)).toBeTruthy();
  });

  it("shows no notice for a story with zero pictures", async () => {
    m.fetch.mockResolvedValue(ok());
    await mount({ userId: "A", storyId: "s1" });
    await screen.findByText(mockStory.scenes[0]!.text);
    await waitFor(() => expect(m.list).toHaveBeenCalled());
    expect(screen.queryByText("Some pictures couldn't load.")).toBeNull();
  });

  it("shows one safe message for not-found and retries on errors", async () => {
    m.fetch.mockResolvedValueOnce({ kind: "error" }).mockResolvedValueOnce({ kind: "not_found" });
    await mount({ userId: "A", storyId: "s1" });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Story not found")).toBeTruthy();
  });

  it("hides content immediately when the account disappears or changes mid-load", async () => {
    const d = deferred<unknown>();
    m.fetch.mockReturnValueOnce(d.promise).mockResolvedValue(ok("B story"));
    await mount({ userId: "A", storyId: "s1" });
    await change({ userId: "B" });
    await act(async () => d.resolve(ok("A story")));
    expect(await screen.findByText("B story")).toBeTruthy();
    expect(screen.queryByText("A story")).toBeNull();
    await change({ userId: null });
    expect(screen.queryByText("B story")).toBeNull();
  });

  it("ignores a late story response after the route changes", async () => {
    const d = deferred<unknown>();
    m.fetch.mockReturnValueOnce(d.promise).mockResolvedValue(ok("Second"));
    await mount({ userId: "A", storyId: "s1" });
    await change({ storyId: "s2" });
    await act(async () => d.resolve(ok("First")));
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(screen.queryByText("First")).toBeNull();
  });

  it("revokes late image URLs after an account change and never shows them", async () => {
    const d = deferred<Blob>();
    m.fetch.mockResolvedValue(ok());
    m.list.mockResolvedValueOnce([1]).mockResolvedValue([]);
    m.download.mockReturnValueOnce(d.promise);
    await mount({ userId: "A", storyId: "s1" });
    await waitFor(() => expect(m.download).toHaveBeenCalled());
    await change({ userId: "B" });
    await act(async () => d.resolve(blob(3)));
    expect(created).toHaveLength(1);
    expect(revoked).toEqual(created);
    expect(screen.queryByAltText(cap(0))).toBeNull();
  });

  it("revokes shown image URLs on unmount", async () => {
    m.fetch.mockResolvedValue(ok());
    m.list.mockResolvedValue([1]);
    m.download.mockResolvedValue(blob(1));
    const r = await mount({ userId: "A", storyId: "s1" });
    await screen.findByAltText(cap(0));
    r.unmount();
    expect(revoked).toEqual(created);
  });

  it("starts at scene 1 when another story opens", async () => {
    m.fetch.mockResolvedValue(ok());
    await mount({ userId: "A", storyId: "s1" });
    await screen.findByText(mockStory.scenes[0]!.text);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Scene 2 of 6")).toBeTruthy();
    await change({ storyId: "s2" });
    expect(await screen.findByText("Scene 1 of 6")).toBeTruthy();
  });

  it("never saves, never shows the save card, never touches local stories", async () => {
    m.fetch.mockResolvedValue(ok());
    await mount({ userId: "A", storyId: "s1" });
    await screen.findByText(mockStory.scenes[0]!.text);
    expect(m.save).not.toHaveBeenCalled();
    expect(screen.queryByText(/(Save|Saving|Saved|save) to My Stories/)).toBeNull();
    expect(storyStore.getApproved()).toBeNull();
    // Only the local format marker may exist; no story content is ever written by the cloud Reader.
    expect(Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i))).toEqual(["kea.v"]);
  });
});
