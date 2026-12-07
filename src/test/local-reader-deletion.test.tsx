import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockStory } from "@/data/mockStory";

const m = vi.hoisted(() => {
  let session: unknown = undefined;
  const subs = new Set<() => void>();
  return {
    status: vi.fn(), save: vi.fn(), clear: vi.fn(),
    getSession: () => session,
    setSession: (s: unknown) => { session = s; subs.forEach((f) => f()); },
    subs,
  };
});
vi.mock("@/lib/use-session", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSession: () => useSyncExternalStore((f) => { m.subs.add(f); return () => m.subs.delete(f); }, m.getSession) };
});
// Cloud calls re-read the session before each request (M5.7A.3): it must agree with what the screen sees.
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: m.getSession() ?? null } }) } } }));
vi.mock("@/lib/cloud-save", () => ({ getCloudStatus: m.status, saveApprovedStory: m.save }));
vi.mock("@/lib/cloud-delete", () => ({ clearLocalCopyStrict: m.clear }));

import { storyStore } from "@/lib/story-store";
import { routeTree } from "@/routeTree.gen";

const as = (id: string) => ({ user: { id } });
function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; }
const title = () => screen.queryByText(mockStory.title);
const sceneText = () => screen.queryByText(mockStory.scenes[0]!.text);

async function open() {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/story"] }), context: { queryClient: new QueryClient() } });
  await router.load();
  return render(<RouterProvider router={router} />);
}
function approve() { storyStore.setDraft(mockStory); storyStore.approveDraft(); return storyStore.getDraftId()!; }
const expectNoContent = () => { expect(title()).toBeNull(); expect(sceneText()).toBeNull(); expect(screen.queryByText(mockStory.discussionQuestions[0]!)).toBeNull(); };

beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear(); m.setSession(as("A"));
  m.clear.mockResolvedValue(true);
  m.save.mockResolvedValue({ ok: true, imageCount: 0, alreadySaved: false });
});

describe("Local Reader deletion handling", () => {
  it("completed deletion: hides all content, clears the matching id, never saves", async () => {
    const id = approve(); m.status.mockResolvedValue("deleted");
    await open();
    expect(await screen.findByText("This story was deleted from My Stories.")).toBeTruthy();
    expectNoContent();
    expect(m.clear).toHaveBeenCalledWith(id); expect(m.clear).toHaveBeenCalledTimes(1);
    expect(m.save).not.toHaveBeenCalled();
    expect(screen.getAllByRole("link", { name: "My Stories" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
  });

  it("pending deletion: in-progress message, same guarantees", async () => {
    const id = approve(); m.status.mockResolvedValue("deletion_pending");
    await open();
    expect(await screen.findByText("This story is being deleted")).toBeTruthy();
    expectNoContent(); expect(m.clear).toHaveBeenCalledWith(id); expect(m.save).not.toHaveBeenCalled();
  });

  it("shows no story content while sign-in is resolving or the check is pending", async () => {
    approve(); m.setSession(undefined);
    const d = deferred<string>(); m.status.mockReturnValue(d.promise);
    await open();
    expect(await screen.findByText("Opening story…")).toBeTruthy(); expectNoContent();
    await act(async () => m.setSession(as("A")));
    await waitFor(() => expect(m.status).toHaveBeenCalled());
    expectNoContent();
    await act(async () => d.resolve("saved"));
    expect(await screen.findByText("Saved to My Stories")).toBeTruthy();
    expect(title()).toBeTruthy();
  });

  it("lookup failure: story stays, no cleanup, no save; retry that finds a marker hides it and cleans up", async () => {
    const id = approve(); m.status.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("deleted");
    await open();
    expect(await screen.findByText("Couldn't save to My Stories. Your story is still here.")).toBeTruthy();
    expect(title()).toBeTruthy(); expect(m.clear).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("This story was deleted from My Stories.")).toBeTruthy();
    expectNoContent(); expect(m.clear).toHaveBeenCalledWith(id);
  });

  it("deletion discovered during a save reaches the gate", async () => {
    const id = approve();
    m.status.mockResolvedValueOnce("not_saved").mockResolvedValueOnce("deletion_pending");
    m.save.mockResolvedValue({ ok: false, error: "permission denied" });
    await open();
    expect(await screen.findByText("This story is being deleted")).toBeTruthy();
    expectNoContent(); expect(m.clear).toHaveBeenCalledWith(id); expect(m.save).toHaveBeenCalledTimes(1);
  });

  it("an ordinary save failure is not treated as deletion", async () => {
    approve(); m.status.mockResolvedValue("not_saved"); m.save.mockResolvedValue({ ok: false, error: "network" });
    await open();
    expect(await screen.findByText("Couldn't save to My Stories. Your story is still here.")).toBeTruthy();
    expect(title()).toBeTruthy(); expect(m.clear).not.toHaveBeenCalled();
  });

  it("normal autosave runs once; saved stories are not re-saved", async () => {
    approve(); m.status.mockResolvedValueOnce("not_saved");
    await open();
    expect(await screen.findByText("Saved to My Stories")).toBeTruthy();
    expect(m.save).toHaveBeenCalledTimes(1);
  });

  it("signed out: story shown, no lookup", async () => {
    approve(); m.setSession(null);
    await open();
    expect(await screen.findByText("Sign in to save this story to My Stories.")).toBeTruthy();
    expect(title()).toBeTruthy(); expect(m.status).not.toHaveBeenCalled();
  });

  it("a late deletion answer for a previous account neither updates nor cleans up", async () => {
    approve();
    const d = deferred<string>(); m.status.mockReturnValueOnce(d.promise).mockResolvedValue("saved");
    await open();
    await waitFor(() => expect(m.status).toHaveBeenCalledTimes(1));
    await act(async () => m.setSession(as("B")));
    // M5.7A.3: the story belongs to A, so B is never shown it and nothing is checked or saved for B.
    expect(await screen.findByText("No approved story yet")).toBeTruthy();
    await act(async () => d.resolve("deleted"));
    expect(m.clear).not.toHaveBeenCalled();
    expect(m.status).toHaveBeenCalledTimes(1);
    expect(m.save).not.toHaveBeenCalled();
    expectNoContent();
    expect(storyStore.getApproved()).toBeNull();
  });

  it("cleanup failure keeps content hidden and says so", async () => {
    approve(); m.status.mockResolvedValue("deleted"); m.clear.mockResolvedValue(false);
    await open();
    expect(await screen.findByText(/couldn't be fully cleared/)).toBeTruthy();
    expectNoContent();
  });
});
