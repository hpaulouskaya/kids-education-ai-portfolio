import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockStory } from "@/data/mockStory";

const m = vi.hoisted(() => ({ del: vi.fn(), finish: vi.fn(), orphans: vi.fn(), list: vi.fn(), download: vi.fn(), fetch: vi.fn(), listImgs: vi.fn(), save: vi.fn(), gen: vi.fn() }));
vi.mock("@/lib/cloud-delete", () => ({ deleteStory: m.del, finishDeletion: m.finish, listOrphanedDeletions: m.orphans, clearLocalCopy: vi.fn() }));
vi.mock("@/lib/cloud-library", async (orig) => ({ ...(await orig<object>()), listSavedStories: m.list }));
vi.mock("@/lib/cloud-read", () => ({ downloadSceneImage: m.download, fetchCloudStory: m.fetch, listSceneImages: m.listImgs }));
vi.mock("@/lib/cloud-save", () => ({ saveApprovedStory: m.save, getCloudStatus: m.save }));
vi.mock("@/lib/story.functions", () => ({ generateStory: m.gen }));

import { MyStoriesGate } from "@/components/MyStoriesLibrary";
import { CloudStoryGate } from "@/components/CloudStoryReader";
import { StoryReaderView } from "@/components/StoryReaderView";

function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; }
const item = (id: string, o: Partial<Record<string, unknown>> = {}) => ({ id, title: `Story ${id}`, storyType: "social", language: "en", childAge: 6, imageCount: 6, savedAt: "2026-11-25T03:32:54Z", ...o });
const ok = (items: unknown[], hasMore = false, pendingIds: string[] = []) => ({ kind: "ok", items, hasMore, pendingIds });

let uid: string | null = "A";
const subs = new Set<() => void>();
function Lib() { const u = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => uid); return <MyStoriesGate userId={u} />; }
function ReaderPage() { return <CloudStoryGate userId="A" storyId={(storyRoute.useParams() as { storyId: string }).storyId} />; }
const root = createRootRoute({ component: () => <Outlet /> });
const libRoute = createRoute({ getParentRoute: () => root, path: "/my-stories", component: Lib });
const storyRoute = createRoute({ getParentRoute: () => root, path: "/story/$storyId", component: ReaderPage });
const homeRoute = createRoute({ getParentRoute: () => root, path: "/", component: () => <StoryReaderView story={mockStory} renderImage={() => null} /> });
async function mount(path = "/my-stories") {
  const router = createRouter({ routeTree: root.addChildren([libRoute, storyRoute, homeRoute]), history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}
async function switchUser(u: string | null) { uid = u; await act(async () => { subs.forEach((f) => f()); }); }

let created: string[] = []; let revoked: string[] = [];
beforeEach(() => {
  vi.clearAllMocks(); uid = "A"; created = []; revoked = [];
  let n = 0;
  URL.createObjectURL = vi.fn(() => { const u = `blob:${++n}`; created.push(u); return u; });
  URL.revokeObjectURL = vi.fn((u: string) => { revoked.push(u); });
  m.download.mockResolvedValue(new Blob([new Uint8Array(3)]));
  m.finish.mockReset(); m.del.mockReset(); m.orphans.mockReset();
  m.orphans.mockResolvedValue([]); m.finish.mockResolvedValue("deleted");
});

describe("My Stories library", () => {
  it("shows loading, then cards in given order with existing mode labels and metadata", async () => {
    const d = deferred<unknown>(); m.list.mockReturnValue(d.promise);
    await mount();
    expect(screen.getByRole("status", { name: "Loading stories" })).toBeTruthy();
    await act(async () => d.resolve(ok([item("b", { storyType: "discover", language: "ru", childAge: 7 }), item("a")])));
    const titles = (await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent);
    expect(titles).toEqual(["Story b", "Story a"]);
    expect(screen.getByText("Explore & Discover")).toBeTruthy();
    expect(screen.getByText("Feelings & Everyday Life")).toBeTruthy();
    expect(screen.getByText(/Русский · Age 7 · Saved/)).toBeTruthy();
  });

  it("empty state", async () => {
    m.list.mockResolvedValue(ok([]));
    await mount();
    expect(await screen.findByText("No saved stories yet")).toBeTruthy();
  });

  it("error state with working retry", async () => {
    m.list.mockResolvedValueOnce({ kind: "error" }).mockResolvedValueOnce(ok([item("a")]));
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Story a")).toBeTruthy();
    expect(m.list).toHaveBeenCalledTimes(2);
  });

  it("limit message only when more stories exist", async () => {
    m.list.mockResolvedValue(ok([item("a")], true));
    await mount();
    expect(await screen.findByRole("note")).toBeTruthy();
  });
  it("no limit message otherwise", async () => {
    m.list.mockResolvedValue(ok([item("a")]));
    await mount();
    await screen.findByText("Story a");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("covers: scene 1 only, one attempt per card, none when image_count is 0, failure → fallback without retry", async () => {
    m.list.mockResolvedValue(ok([item("a"), item("z", { imageCount: 0 }), item("f")]));
    m.download.mockImplementation(async (_u: string, id: string) => { if (id === "f") throw new Error("x"); return new Blob([new Uint8Array(1)]); });
    await mount();
    await waitFor(() => expect(m.download).toHaveBeenCalledTimes(2));
    expect(m.download.mock.calls).toEqual(expect.arrayContaining([["A", "a", 1], ["A", "f", 1]]));
    await waitFor(() => expect(screen.getAllByTestId("cover-fallback")).toHaveLength(2));
    expect(document.querySelectorAll("img")).toHaveLength(1);
    expect(m.download).toHaveBeenCalledTimes(2);
  });

  it("account switch drops old cards, revokes covers, and ignores late responses from the old account", async () => {
    const late = deferred<Blob>();
    m.list.mockResolvedValueOnce(ok([item("a1"), item("a2")]));
    m.download.mockImplementationOnce(async () => new Blob([new Uint8Array(1)])).mockImplementationOnce(() => late.promise);
    await mount();
    await waitFor(() => expect(created).toHaveLength(1));
    const bList = deferred<unknown>(); m.list.mockReturnValueOnce(bList.promise);
    await switchUser("B");
    expect(screen.queryByText("Story a1")).toBeNull();
    expect(revoked).toContain(created[0]);
    await act(async () => late.resolve(new Blob([new Uint8Array(1)])));
    expect(created).toHaveLength(2); expect(revoked).toContain(created[1]); // late URL revoked, never shown
    expect(document.querySelectorAll("img")).toHaveLength(0);
    await act(async () => bList.resolve(ok([item("b1")])));
    expect(await screen.findByText("Story b1")).toBeTruthy();
    expect(screen.queryByText("Story a2")).toBeNull();
  });

  it("stale list response for the previous account is discarded", async () => {
    const aList = deferred<unknown>(); m.list.mockReturnValueOnce(aList.promise).mockResolvedValueOnce(ok([item("b1")]));
    await mount();
    await switchUser("B");
    await act(async () => aList.resolve(ok([item("a1")])));
    expect(await screen.findByText("Story b1")).toBeTruthy();
    expect(screen.queryByText("Story a1")).toBeNull();
  });

  it("signed out renders nothing private", async () => {
    uid = null; m.list.mockResolvedValue(ok([item("a")]));
    await mount();
    expect(m.list).not.toHaveBeenCalled();
  });

  it("card opens the Cloud Reader by id, whose back link returns to My Stories; nothing saves or generates", async () => {
    m.list.mockResolvedValue(ok([item("s1")]));
    m.fetch.mockResolvedValue({ kind: "ok", story: mockStory, storyType: "social" });
    m.listImgs.mockResolvedValue([]);
    const router = await mount();
    fireEvent.click(await screen.findByText("Story s1"));
    await screen.findByText(mockStory.scenes[0]!.text);
    expect(router.state.location.pathname).toBe("/story/s1");
    expect(m.fetch).toHaveBeenCalledWith("s1");
    fireEvent.click(screen.getByRole("link", { name: "← My Stories" }));
    await screen.findByText("Story s1");
    expect(router.state.location.pathname).toBe("/my-stories");
    expect(m.save).not.toHaveBeenCalled(); expect(m.gen).not.toHaveBeenCalled();
  });

  it("local Reader keeps its New story link to home", async () => {
    await mount("/");
    expect(screen.getByRole("link", { name: "← New story" }).getAttribute("href")).toBe("/");
  });
});

describe("My Stories deletion", () => {
  it("dialog names the story; cancel keeps it; confirm shows Deleting… then removes card after confirmed deletion", async () => {
    m.list.mockResolvedValue(ok([item("a"), item("b")]));
    const d = deferred<string>(); m.del.mockReturnValue(d.promise);
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete “Story a”" }));
    expect(await screen.findByText("“Story a”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Delete this story?")).toBeNull());
    expect(m.del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete “Story a”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Deleting…" })); // double submit ignored
    expect(m.del).toHaveBeenCalledTimes(1);
    expect(m.del).toHaveBeenCalledWith("a", "A");
    expect(screen.getByText("Story a")).toBeTruthy();
    await act(async () => d.resolve("deleted"));
    expect(await screen.findByText("Story deleted.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Story a" })).toBeNull();
    expect(screen.getByText("Story b")).toBeTruthy();
  });

  it("failure before the tombstone keeps the story visible and offers Try again", async () => {
    m.list.mockResolvedValue(ok([item("a")]));
    m.del.mockResolvedValueOnce("not_started").mockResolvedValueOnce("deleted");
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete “Story a”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Nothing was changed/)).toBeTruthy();
    expect(screen.queryByText("Story deleted.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Story deleted.")).toBeTruthy();
  });

  it("failure after the tombstone hides the story and shows a pending note with retry", async () => {
    m.list.mockResolvedValue(ok([item("a")]));
    m.del.mockResolvedValue("pending"); m.finish.mockResolvedValueOnce("pending").mockResolvedValueOnce("deleted");
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete “Story a”" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Couldn't finish deleting 1 story/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Story a" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn't finish deleting/)).toBeNull());
  });

  it("pending deletions from an earlier visit get one automatic finish attempt and a note on failure", async () => {
    m.list.mockResolvedValue(ok([item("a")], false, ["p1"]));
    m.finish.mockResolvedValue("pending");
    await mount();
    expect(await screen.findByText(/Couldn't finish deleting 1 story/)).toBeTruthy();
    expect(m.finish).toHaveBeenCalledTimes(1);
    expect(m.finish).toHaveBeenCalledWith("p1", "A");
  });

  it("late orphan files of finished deletions are cleaned up on load", async () => {
    m.list.mockResolvedValue(ok([]));
    m.orphans.mockResolvedValue(["o1"]);
    await mount();
    await waitFor(() => expect(m.finish).toHaveBeenCalledWith("o1", "A"));
  });
});

describe("automatic deletion recovery (StrictMode lifecycle)", () => {
  async function mountStrict() {
    const { StrictMode } = await import("react");
    const router = createRouter({ routeTree: root.addChildren([libRoute, storyRoute, homeRoute]), history: createMemoryHistory({ initialEntries: ["/my-stories"] }) });
    await router.load();
    return render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  }
  const btn = (name: RegExp) => screen.findByRole("button", { name });

  it("success clears finishing state and shows confirmation; unrelated story stays", async () => {
    m.list.mockResolvedValue(ok([item("keep")], false, ["p1"]));
    const d = deferred<string>(); m.finish.mockReturnValue(d.promise);
    await mountStrict();
    expect(await screen.findByText("Finishing deletion…")).toBeTruthy();
    await act(async () => d.resolve("deleted"));
    await waitFor(() => expect(screen.queryByText("Finishing deletion…")).toBeNull());
    expect(screen.getByText("Story deleted.")).toBeTruthy();
    expect(screen.getByText("Story keep")).toBeTruthy();
  });

  it("failure exits finishing state, enables retry; manual retry then succeeds", async () => {
    m.list.mockResolvedValue(ok([], false, ["p1"]));
    const d = deferred<string>(); m.finish.mockReturnValueOnce(d.promise);
    await mountStrict();
    await act(async () => d.resolve("pending"));
    const retry = await btn(/Try again/);
    expect(screen.getByText(/Couldn't finish deleting 1 story/)).toBeTruthy();
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    m.finish.mockResolvedValueOnce("deleted");
    await act(async () => { fireEvent.click(retry); });
    await waitFor(() => expect(screen.getByText("Story deleted.")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Try again|Finish deleting/ })).toBeNull();
  });

  it("no concurrent recovery: one call per pending id while in flight, clicks ignored", async () => {
    m.list.mockResolvedValue(ok([], false, ["p1"]));
    const d = deferred<string>(); m.finish.mockReturnValue(d.promise);
    await mountStrict();
    const b = await btn(/Finish deleting|Try again/);
    fireEvent.click(b); fireEvent.click(b);
    await waitFor(() => expect(m.finish).toHaveBeenCalled());
    expect(m.finish.mock.calls.filter((c) => c[0] === "p1")).toHaveLength(1);
    await act(async () => d.resolve("deleted"));
  });

  it("unexpected exception clears busy and allows retry", async () => {
    m.list.mockResolvedValue(ok([], false, ["p1"]));
    m.finish.mockRejectedValueOnce(new Error("boom"));
    await mountStrict();
    const retry = await btn(/Try again/);
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Finishing deletion…")).toBeNull();
  });

  it("unmount during in-flight recovery is safe", async () => {
    m.list.mockResolvedValue(ok([], false, ["p1"]));
    const d = deferred<string>(); m.finish.mockReturnValue(d.promise);
    const r = await mountStrict();
    await screen.findByText("Finishing deletion…");
    r.unmount();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => d.resolve("deleted"));
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("account change during recovery: new account never sees old result", async () => {
    m.list.mockImplementation(async () => (uid === "A" ? ok([], false, ["a1"]) : ok([item("b1")])));
    const d = deferred<string>(); m.finish.mockReturnValue(d.promise);
    await mountStrict();
    await screen.findByText("Finishing deletion…");
    await switchUser("B");
    expect(await screen.findByText("Story b1")).toBeTruthy();
    await act(async () => d.resolve("deleted"));
    expect(screen.queryByText("Story deleted.")).toBeNull();
    expect(screen.queryByText(/Finishing deletion|still being deleted|Couldn't finish/)).toBeNull();
  });

  it("mixed outcomes: deleted ids leave the pending set, failed stay hidden and retryable", async () => {
    m.list.mockResolvedValue(ok([item("keep")], false, ["p1", "p2", "p3"]));
    m.finish.mockImplementation(async (id: string) => (id === "p2" ? "pending" : "deleted"));
    await mountStrict();
    expect(await screen.findByText(/Couldn't finish deleting 1 story/)).toBeTruthy();
    expect(screen.getByText("Story keep")).toBeTruthy();
    m.finish.mockClear(); m.finish.mockResolvedValue("deleted");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Try again/ })); });
    expect(m.finish.mock.calls.map((c) => c[0])).toEqual(["p2"]);
    await waitFor(() => expect(screen.getByText("Story deleted.")).toBeTruthy());
  });
});
