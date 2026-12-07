// M5.7A.3 — local draft privacy across sign-in changes. Synthetic content, mocked session, mocked AI
// transport and a fake cloud that records which account each request was sent under. No paid calls.
import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Call = { op: string; as: string | null };
type Row = { owner: string; saved_at: string | null };
const m = vi.hoisted(() => {
  let session: { user: { id: string } } | null | undefined;
  const subs = new Set<() => void>();
  const cloud = { rows: new Map<string, Row>(), calls: [] as Call[], hold: null as Promise<void> | null, statusFails: false };
  const uid = () => session?.user.id ?? null;
  const rec = (op: string) => { cloud.calls.push({ op, as: uid() }); };
  const setSession = (s: typeof session) => { session = s; subs.forEach((f) => f()); };
  const from = (t: string) => {
    let id = ""; let patch: Partial<Row> | null = null;
    const q: Record<string, unknown> = {};
    Object.assign(q, {
      select: () => q,
      eq: (_c: string, v: string) => { id = v; return q; },
      maybeSingle: async () => {
        rec(t === "stories" ? "status" : "tombstone");
        if (cloud.statusFails) return { data: null, error: new Error("offline") };
        const r = cloud.rows.get(id);
        return { data: t === "stories" && r && r.owner === uid() ? { saved_at: r.saved_at, image_count: 0 } : null, error: null };
      },
      upsert: async (row: { id: string; owner_id: string }) => {
        rec("insert");
        const allowed = row.owner_id === uid(); // owner rule, decided by the session the request was sent with
        if (cloud.hold) await cloud.hold;
        if (!allowed) return { error: new Error("row-level security") };
        if (!cloud.rows.has(row.id)) cloud.rows.set(row.id, { owner: row.owner_id, saved_at: null });
        return { error: null };
      },
      update: (p: Partial<Row>) => { patch = p; return q; },
      is: async () => {
        rec("finalize");
        const r = cloud.rows.get(id);
        if (r && r.owner === uid() && !r.saved_at && patch) r.saved_at = patch.saved_at ?? null;
        return { error: null };
      },
    });
    return q;
  };
  return {
    cloud, subs, setSession, getSession: () => session, from,
    gen: vi.fn(), draw: vi.fn(),
    signOut: vi.fn(async () => { setSession(null); return { error: null }; }),
    upload: vi.fn(async () => { rec("upload"); return { error: null }; }),
  };
});
vi.mock("@/lib/use-session", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSession: () => useSyncExternalStore((f) => { m.subs.add(f); return () => m.subs.delete(f); }, m.getSession) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: m.getSession() ?? null } }), signOut: m.signOut },
    from: m.from,
    storage: { from: () => ({ upload: m.upload }) },
  },
}));
vi.mock("@tanstack/react-start", async (orig) => ({ ...(await orig<Record<string, unknown>>()), useServerFn: (f: unknown) => f }));
// Plain stand-in for the dialog shell: two real dialogs opened in one jsdom process stall the test runner.
// The confirmation's wording, buttons and decisions under test are the app's own (SignOutDialog, AuthControl).
vi.mock("@/components/ui/alert-dialog", () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    AlertDialog: ({ open, children }: { open: boolean; children?: React.ReactNode }) => (open ? <div role="alertdialog">{children}</div> : null),
    AlertDialogContent: Box, AlertDialogHeader: Box, AlertDialogFooter: Box, AlertDialogTitle: Box, AlertDialogDescription: Box,
    AlertDialogCancel: ({ children, disabled, onClick }: { children?: React.ReactNode; disabled?: boolean; onClick?: () => void }) => <button disabled={disabled} onClick={onClick}>{children}</button>,
  };
});
vi.mock("@/lib/story.functions", () => ({ generateStory: m.gen }));
vi.mock("@/lib/illustration.functions", () => ({ generateSceneIllustration: m.draw }));

import { buildExperimentExport } from "@/components/ExperimentExport";
import { CLEANUP_NOTE } from "@/components/SignOutDialog";
import { goldenExampleStory } from "@/data/goldenExampleStory";
import { mockStory } from "@/data/mockStory";
import { saveApprovedStory } from "@/lib/cloud-save";
import * as pictures from "@/lib/illustration-store";
import { currentAccount, observeIdentity, retryPendingCleanup, takeTicket, ticketValid } from "@/lib/local-lifecycle";
import { ANON, storyStore } from "@/lib/story-store";
import { routeTree } from "@/routeTree.gen";

const as = (id: string) => ({ user: { id } });
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const SECRET = "Synthetic worry about the dark";
const INPUTS = { age: 6, language: "en" as const, situation: SECRET, goal: "Feeling brave", storyType: "social" as const };
const STORY2 = { ...mockStory, title: "Second synthetic story" };
const blob = () => pictures.dataUrlToBlob(PNG);
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const signIn = (id: string | null | undefined) => act(async () => { m.setSession(id ? as(id) : (id as null | undefined)); });

async function open(path: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }), context: { queryClient: new QueryClient() } });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}
/** A's (or anyone's) local workspace, written the way the app writes it. */
function seed(owner: string, o: { approve?: boolean; source?: "ai" | "example" } = {}) {
  storyStore.setInputs(INPUTS, owner);
  storyStore.setDraft(mockStory, owner, o.source ?? "ai");
  if (o.approve) storyStore.approveDraft();
  return storyStore.getDraftId()!;
}
const title = () => screen.queryByText(mockStory.title);
const situation = () => screen.getByPlaceholderText(/What happened/) as HTMLTextAreaElement;
const contentKeys = () => Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k !== "kea.v");
const sentAs = (who: string) => m.cloud.calls.filter((c) => c.as === who).map((c) => c.op);

function db(): Promise<IDBDatabase> { return new Promise((res, rej) => { const r = indexedDB.open("kea-illustrations", 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
/** Physical record, bypassing the app's owner-checked loader. */
async function raw(draftId: string, sceneId: number): Promise<{ owner?: string; v?: number } | undefined> {
  const d = await db();
  return new Promise((res, rej) => { const g = d.transaction("images").objectStore("images").get([draftId, sceneId]); g.onsuccess = () => res(g.result); g.onerror = () => rej(g.error); });
}
async function rawPut(rec: Record<string, unknown>) {
  const d = await db();
  await new Promise<void>((res, rej) => { const tx = d.transaction("images", "readwrite"); tx.objectStore("images").put(rec); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

beforeAll(async () => { await pictures.runCleanup(); });
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks();
  sessionStorage.clear(); localStorage.clear();
  m.cloud.rows.clear(); m.cloud.calls.length = 0; m.cloud.hold = null; m.cloud.statusFails = false;
  m.setSession(null);
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
  vi.spyOn(pictures, "blobToJpegDataUrl").mockResolvedValue("data:image/jpeg;base64,cmVm");
});

describe("ownership of browser-kept content", () => {
  it("1. anonymous answers survive the first sign-in and nothing is generated", async () => {
    await open("/");
    fireEvent.change(situation(), { target: { value: SECRET } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });
    expect((await screen.findByRole("status")).textContent).toContain("Your answers will be saved");
    expect(storyStore.getOwner()).toBe(ANON);
    await signIn("A");
    await waitFor(() => expect(storyStore.getOwner()).toBe("A"));
    expect(situation().value).toBe(SECRET);
    expect(m.gen).not.toHaveBeenCalled();
  });

  it("2. same account: draft, approval and pictures survive a refresh", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), { characters: [] }, "A");
    await open("/review");
    expect(await screen.findByRole("heading", { name: mockStory.title })).toBeTruthy();
    expect(await screen.findByRole("img", { name: /Illustration for scene 1/ })).toBeTruthy();
    cleanup();
    await open("/story");
    expect(await screen.findByAltText(mockStory.scenes[0]!.illustration.caption)).toBeTruthy();
    expect(storyStore.getDraftId()).toBe(id);
  });

  it("11. the ready-made example opens signed out, and signing out with it needs no warning", async () => {
    await open("/");
    const example = await screen.findByRole("button", { name: "Explore an Example Story" });
    await waitFor(() => expect(example).not.toBeDisabled());
    await act(async () => { fireEvent.click(example); });
    expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
    expect([storyStore.getOwner(), storyStore.getSource()]).toEqual([ANON, "example"]);
    expect(m.gen).not.toHaveBeenCalled();
    await signIn("A"); // claimed, still the example
    expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign out" })); });
    await waitFor(() => expect(m.signOut).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("13. legacy unowned content is dropped, never claimed, and only unmarked pictures are removed", async () => {
    sessionStorage.setItem("kea.inputs", JSON.stringify(INPUTS));
    sessionStorage.setItem("kea.draft", JSON.stringify(mockStory));
    sessionStorage.setItem("kea.approved", JSON.stringify(mockStory));
    sessionStorage.setItem("kea.draftId", JSON.stringify("legacy-draft"));
    await rawPut({ draftId: "legacy-draft", sceneId: 1, createdAt: Date.now(), blob: await blob() });
    await pictures.saveIllustration("current-draft", 1, await blob(), Date.now(), undefined, "B");
    expect(await pictures.loadIllustration("legacy-draft", 1, "B")).toBeNull(); // unreadable even before removal
    await signIn("B");
    await open("/");
    await tick();
    expect(situation().value).toBe("");
    expect(contentKeys()).toEqual([]);
    expect(storyStore.getOwner()).toBeNull();
    await retryPendingCleanup(true);
    expect(await raw("legacy-draft", 1)).toBeUndefined();
    expect(await raw("current-draft", 1)).toMatchObject({ v: 2, owner: "B" });
    cleanup();
    await open("/story");
    expect(await screen.findByText("No approved story yet")).toBeTruthy();
  });

  it("13b. content without an owner stamp is treated as legacy even with the format marker", () => {
    sessionStorage.setItem("kea.v", "2");
    sessionStorage.setItem("kea.draft", JSON.stringify(mockStory));
    expect(storyStore.getDraft()).toBeNull();
    expect(contentKeys()).toEqual([]);
  });

  it("20. nothing private is rendered while the session is still loading", async () => {
    seed("A", { approve: true });
    await signIn(undefined);
    await open("/");
    await tick();
    expect(situation().value).toBe("");
    cleanup(); await open("/review"); await tick();
    expect(title()).toBeNull(); expect(screen.queryByText(mockStory.scenes[0]!.text)).toBeNull();
    cleanup(); await open("/story"); await tick();
    expect(screen.getByText("Opening story…")).toBeTruthy();
    expect(title()).toBeNull();
    await signIn("A");
    expect(await screen.findByText(mockStory.title)).toBeTruthy();
  });
});

describe("sign-out", () => {
  async function atReview(owner = "A") {
    await signIn(owner);
    const id = seed(owner);
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), { characters: [] }, owner);
    const router = await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    return { id, router };
  }
  const clickSignOut = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign out" })); });

  it("14. Cancel keeps the session and every piece of content", async () => {
    const { id } = await atReview();
    await clickSignOut();
    expect((await screen.findByRole("alertdialog")).textContent).toContain("isn't saved to My Stories yet");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel" })); });
    expect(m.signOut).not.toHaveBeenCalled();
    expect(m.getSession()).toEqual(as("A"));
    expect(screen.getByRole("heading", { name: mockStory.title })).toBeTruthy();
    expect(storyStore.getDraftId()).toBe(id);
    expect(storyStore.getInputs()).toMatchObject({ situation: SECRET });
    expect(await pictures.loadIllustration(id, 1, "A")).not.toBeNull();
  });

  it("3 + 5. confirming removes answers, story and pictures; Back and direct links show nothing", async () => {
    const { id, router } = await atReview();
    await clickSignOut();
    const confirm = await screen.findByRole("button", { name: "Sign out and remove" });
    await act(async () => { fireEvent.click(confirm); });
    await waitFor(() => expect(m.signOut).toHaveBeenCalledTimes(1));
    expect(contentKeys()).toEqual([]);
    await waitFor(async () => expect(await raw(id, 1)).toBeUndefined());
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(situation().value).toBe("");
    expect(screen.queryByText(CLEANUP_NOTE.en)).toBeNull();
    await act(async () => { await router.navigate({ to: "/review" }); });
    expect(await screen.findByText("No story to review yet")).toBeTruthy();
    await act(async () => { await router.navigate({ to: "/story" }); });
    expect(await screen.findByText("No approved story yet")).toBeTruthy();
    await act(async () => { router.history.back(); });
    expect(await screen.findByText("No story to review yet")).toBeTruthy();
    expect(title()).toBeNull();
  });

  it("the warning is in Russian for a Russian story and says so when the saved check fails", async () => {
    await signIn("A");
    storyStore.setDraft({ ...mockStory, language: "ru" }, "A");
    m.cloud.statusFails = true;
    await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    await clickSignOut();
    const text = (await screen.findByRole("alertdialog")).textContent ?? "";
    expect(text).toContain("Выйти и удалить эту историю?");
    expect(text).toContain("Не удалось проверить");
    expect(m.signOut).not.toHaveBeenCalled();
  });

  it("15. no warning when nothing generated is unsaved, and account-owned answers are still cleared", async () => {
    await signIn("A");
    storyStore.setInputs(INPUTS, "A");
    await open("/");
    await waitFor(() => expect(situation().value).toBe(SECRET));
    await clickSignOut();
    await waitFor(() => expect(m.signOut).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(storyStore.getInputs()).toBeNull();
    await waitFor(() => expect(situation().value).toBe(""));
  });

  it("16. a story already in My Stories needs no warning and is untouched by the local cleanup", async () => {
    const { id } = await atReview();
    m.cloud.rows.set(id, { owner: "A", saved_at: "2026-12-01T00:00:00Z" });
    m.cloud.calls.length = 0;
    await clickSignOut();
    await waitFor(() => expect(m.signOut).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(contentKeys()).toEqual([]);
    expect(m.cloud.rows.get(id)).toEqual({ owner: "A", saved_at: "2026-12-01T00:00:00Z" });
    expect(m.cloud.calls.map((c) => c.op).filter((op) => op !== "status" && op !== "tombstone")).toEqual([]); // reads only
  });

  it("17. when pictures cannot be removed, access is still revoked and the message does not claim deletion", async () => {
    const { id } = await atReview();
    const del = vi.spyOn(pictures, "deleteDraftIllustrations").mockRejectedValue(new Error("storage refused"));
    await clickSignOut();
    const confirm = await screen.findByRole("button", { name: "Sign out and remove" });
    await act(async () => { fireEvent.click(confirm); });
    expect(await screen.findByText(CLEANUP_NOTE.en)).toBeTruthy();
    expect(CLEANUP_NOTE.en).toContain("couldn't be removed");
    expect(m.signOut).toHaveBeenCalledTimes(1); // sign-out is not blocked
    expect(contentKeys()).toEqual([]);
    expect(await raw(id, 1)).toMatchObject({ owner: "A" }); // physically still on the device ...
    expect(JSON.parse(localStorage.getItem("kea.cleanup")!)).toEqual([{ d: id, o: "A" }]); // ... and queued, ids only
    // ... yet unreachable for the next parent: not shown, not exportable, not usable as a reference.
    await signIn("B");
    expect(await pictures.loadIllustration(id, 1, "B")).toBeNull();
    expect(await pictures.countDraftIllustrations(id, "B")).toBe(0);
    storyStore.setDraft(mockStory, "B");
    await expect(buildExperimentExport(mockStory, id)).rejects.toThrow(/Scene 1 has no saved illustration/);
    // A later load retries, scoped to that draft and owner.
    del.mockRestore();
    await pictures.saveIllustration(id, 2, await blob(), Date.now(), undefined, "B"); // someone else's record under the same id is left alone
    await retryPendingCleanup(true);
    expect(await raw(id, 1)).toBeUndefined();
    expect(await raw(id, 2)).toMatchObject({ owner: "B" });
    expect(localStorage.getItem("kea.cleanup")).toBeNull();
  });
});

describe("a different or missing identity", () => {
  it("4 + 6 + 10. another parent (also via another tab) sees none of A's answers, story or pictures", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), { characters: [] }, "A");
    await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    await signIn("B"); // the session changed underneath this tab
    expect(await screen.findByText("No story to review yet")).toBeTruthy();
    expect(title()).toBeNull();
    expect(screen.queryByRole("img", { name: /Illustration for scene 1/ })).toBeNull();
    expect(contentKeys()).toEqual([]);
    expect(await pictures.loadIllustration(id, 1, "B")).toBeNull();
    await waitFor(async () => expect(await raw(id, 1)).toBeUndefined());
    cleanup(); await open("/");
    await tick();
    expect(situation().value).toBe("");
  });

  it("6. A's scene 1 is never used as B's reference", async () => {
    const { SceneIllustrationPreview } = await import("@/components/SceneIllustrationPreview");
    await pictures.saveIllustration("shared-id", 1, await blob(), Date.now(), { characters: [{ name: "x" }] }, "A");
    await signIn("B");
    storyStore.setDraft(mockStory, "B");
    render(<SceneIllustrationPreview story={mockStory} draftId="shared-id" generate={m.draw} sceneIndex={1} />);
    await tick();
    expect(screen.getByText("Draw scene 1 first.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(m.draw).not.toHaveBeenCalled();
  });

  it("7. B is never offered A's approved story, so nothing is saved under B", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    m.cloud.rows.set(id, { owner: "A", saved_at: "2026-12-01T00:00:00Z" });
    await signIn(null); // session ended without the Sign out button
    await signIn("B");
    await open("/story");
    expect(await screen.findByText("No approved story yet")).toBeTruthy();
    await tick();
    expect(sentAs("B")).toEqual([]);
    expect(m.upload).not.toHaveBeenCalled();
    expect([...m.cloud.rows.values()]).toEqual([{ owner: "A", saved_at: "2026-12-01T00:00:00Z" }]);
  });

  it("9. an expired session hides the story without destroying it; the same parent gets it back", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    m.cloud.rows.set(id, { owner: "A", saved_at: "2026-12-01T00:00:00Z" });
    await open("/story");
    expect(await screen.findByText(mockStory.title)).toBeTruthy();
    await signIn(null);
    expect(await screen.findByText("Sign in again to continue with your story.")).toBeTruthy();
    expect(title()).toBeNull();
    expect(storyStore.getDraftId()).toBe(id); // kept
    await signIn("A");
    expect(await screen.findByText(mockStory.title)).toBeTruthy();
  });

  it("21. the temporary export cannot read another account's picture", async () => {
    await pictures.saveIllustration("exp", 1, await blob(), Date.now(), { characters: [{ name: "x" }] }, "A");
    storyStore.setDraft(mockStory, "A");
    await expect(buildExperimentExport(mockStory, "exp")).resolves.toMatchObject({ draftId: "exp" }); // control: the owner can
    storyStore.setDraft(mockStory, "B");
    await expect(buildExperimentExport(mockStory, "exp")).rejects.toThrow(/Scene 1 has no saved illustration/);
  });

  it("22. a page restored from the back-forward cache re-reads ownership before showing anything", async () => {
    await signIn("A");
    seed("A");
    await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    // While this page was frozen, the parent signed out in another document of the same tab.
    for (const k of contentKeys()) sessionStorage.removeItem(k);
    await act(async () => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
    expect(await screen.findByText("No story to review yet")).toBeTruthy();
    expect(title()).toBeNull();
  });
});

describe("late results", () => {
  it("8. a story finished after the account changed is discarded", async () => {
    await signIn("A");
    const d = deferred<unknown>(); m.gen.mockReturnValue(d.promise);
    await open("/");
    fireEvent.change(situation(), { target: { value: SECRET } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });
    await waitFor(() => expect(m.gen).toHaveBeenCalledTimes(1));
    await signIn("B");
    await act(async () => { d.resolve({ ok: true, story: mockStory }); });
    await tick();
    expect(storyStore.getDraft()).toBeNull();
    expect(contentKeys()).toEqual([]);
    expect(situation().value).toBe("");
  });

  async function drawing(owner = "A") {
    await signIn(owner);
    const id = seed(owner);
    const d = deferred<unknown>(); m.draw.mockReturnValue(d.promise);
    await open("/review");
    const draw = await screen.findByRole("button", { name: "Preview scene 1 illustration" });
    await act(async () => { fireEvent.click(draw); });
    await waitFor(() => expect(m.draw).toHaveBeenCalledTimes(1));
    const finish = async () => { await act(async () => { d.resolve({ ok: true, image: PNG, ms: 5, characters: [], direction: "d" }); }); await tick(); };
    return { id, finish };
  }

  it("control: an undisturbed picture is stored for its owner and shown", async () => {
    const { id, finish } = await drawing();
    await finish();
    expect(await raw(id, 1)).toMatchObject({ v: 2, owner: "A" });
    expect(await screen.findByRole("img", { name: /Illustration for scene 1/ })).toBeTruthy();
  });

  it("8. a picture finished after the account changed is neither stored nor shown", async () => {
    const { id, finish } = await drawing();
    await signIn("B");
    await finish();
    expect(await raw(id, 1)).toBeUndefined();
    expect(screen.queryByRole("img", { name: /Illustration for scene 1/ })).toBeNull();
  });

  it("18. A → signed out → A: the account matches again, yet the earlier result stays invalid", async () => {
    const { id, finish } = await drawing();
    await signIn(null);
    await signIn("A");
    expect(await screen.findByRole("heading", { name: mockStory.title })).toBeTruthy(); // A's draft is back
    await finish();
    expect(await raw(id, 1)).toBeUndefined();
    expect(screen.queryByRole("img", { name: /Illustration for scene 1/ })).toBeNull();
  });

  it("18. A → B → A at the ticket level: same account and owner, different lifecycle", async () => {
    await signIn("A");
    storyStore.setInputs(INPUTS, "A");
    observeIdentity("A");
    const ticket = takeTicket(await currentAccount());
    expect(await ticketValid(ticket)).toBe(true);
    for (const who of [null, "B", null, "A"]) observeIdentity(who);
    expect(storyStore.getOwner()).toBe("A"); // nothing else distinguishes the two moments
    expect(await ticketValid(ticket)).toBe(false);
  });

  it("23. same parent replaces Story 1 with Story 2: the late Story 1 picture is not stored, shown or reusable", async () => {
    const { id, finish } = await drawing();
    await act(async () => { storyStore.setDraft(STORY2, "A"); }); // same account, new draft
    const id2 = storyStore.getDraftId()!;
    expect(id2).not.toBe(id);
    await finish();
    expect(await raw(id, 1)).toBeUndefined();
    expect(await raw(id2, 1)).toBeUndefined();
    expect(await pictures.countDraftIllustrations(id2, "A")).toBe(0); // nothing for scenes 2–6 to use as a reference
    cleanup(); await open("/review");
    expect(await screen.findByRole("heading", { name: STORY2.title })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Illustration for scene 1/ })).toBeNull();
  });
});

describe("cloud save identity", () => {
  it("control: A's approved story is saved under A", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    await open("/story");
    expect(await screen.findByText("Saved to My Stories")).toBeTruthy();
    expect(m.cloud.rows.get(id)).toMatchObject({ owner: "A" });
    expect(m.cloud.rows.get(id)!.saved_at).toBeTruthy();
    expect(new Set(m.cloud.calls.map((c) => c.as))).toEqual(new Set(["A"]));
  });

  it("19. a save started by A sends nothing further once B is signed in", async () => {
    await signIn("A");
    const id = seed("A", { approve: true });
    const gate = deferred<void>(); m.cloud.hold = gate.promise;
    await open("/story");
    await waitFor(() => expect(m.cloud.calls.some((c) => c.op === "insert")).toBe(true)); // already sent under A
    const before = m.cloud.calls.length;
    await signIn("B");
    await act(async () => { gate.resolve(); });
    await tick();
    expect(m.cloud.calls.slice(before)).toEqual([]); // no completion, read-back or upload under any session
    expect(sentAs("B")).toEqual([]);
    expect(m.cloud.rows.get(id)).toEqual({ owner: "A", saved_at: null }); // resumable by A, invisible to B
    expect(screen.queryByText("Saved to My Stories")).toBeNull();
    expect(title()).toBeNull();
  });

  it("19. the save stops at every request boundary, and an insert that slipped out under B is refused", async () => {
    await signIn("A");
    const args = { story: mockStory, storyId: "boundary", userId: "A", storyType: "social" };
    const deps = { loadImage: async () => new Blob(["x"]) as unknown as Blob, toWebp: async (b: Blob) => b };
    await saveApprovedStory(args, deps);
    const full = m.cloud.calls.map((c) => c.op);
    expect(full.filter((op) => op === "upload")).toHaveLength(6);
    const boundaries = 1 + 1 + 6 + 1 + 1; // status, insert, six uploads, completion, read-back
    for (let allowed = 0; allowed < boundaries; allowed++) {
      m.cloud.rows.clear(); m.cloud.calls.length = 0;
      let asked = 0;
      const res = await saveApprovedStory(args, { ...deps, guard: async () => asked++ < allowed });
      expect(res).toEqual({ ok: false, error: "cancelled" });
      const sent = m.cloud.calls.map((c) => c.op);
      expect(sent.length).toBeLessThan(full.length);
      expect(sent).toEqual(full.slice(0, sent.length)); // a strict prefix: nothing after the stop
      // A request that was already sent stands; only a stop before the completion request leaves the story incomplete.
      if (!sent.includes("finalize")) expect(m.cloud.rows.get("boundary")?.saved_at ?? null).toBeNull();
    }
    // Without the guard (the previous behaviour) the owner rule is the only barrier: the row is refused for B.
    m.cloud.rows.clear(); m.cloud.calls.length = 0;
    await signIn("B");
    expect((await saveApprovedStory(args, deps)).ok).toBe(false);
    expect(m.cloud.rows.size).toBe(0);
  });
});

// M5.7A.3b — pictures stamped "anon" and the cloud-deletion cleanup under the ownership model.
describe("anonymous-stamped pictures and unrelated accounts", () => {
  it("a claimed anonymous workspace restamps its pictures, after which no other account can read them", async () => {
    const id = seed(ANON);
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), { characters: [{ name: "x" }] }, ANON);
    await signIn("A");
    await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    expect(storyStore.getOwner()).toBe("A");
    await waitFor(async () => expect(await raw(id, 1)).toMatchObject({ owner: "A" }));
    expect(await pictures.loadIllustration(id, 1, "B")).toBeNull();
    expect(await pictures.countDraftIllustrations(id, "B")).toBe(0);
  });

  it("a picture left anonymous by a failed restamp is removed with the workspace and never reaches Parent B", async () => {
    const id = seed(ANON);
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), { characters: [{ name: "x" }] }, ANON);
    vi.spyOn(pictures, "claimDraftIllustrations").mockRejectedValue(new Error("storage refused"));
    await signIn("A");
    await open("/review");
    await screen.findByRole("heading", { name: mockStory.title });
    expect(await raw(id, 1)).toMatchObject({ owner: ANON }); // still anonymous: readable only through A's workspace, which holds this draft id
    await signIn("B"); // another parent on the same tab
    expect(await screen.findByText("No story to review yet")).toBeTruthy();
    expect(storyStore.rawDraftId()).toBeNull(); // B is never handed A's draft id
    await waitFor(async () => expect(await raw(id, 1)).toBeUndefined()); // the anonymous record went with A's workspace
    storyStore.setDraft(STORY2, "B");
    const own = storyStore.getDraftId()!;
    expect(own).not.toBe(id);
    expect(await pictures.countDraftIllustrations(own, "B")).toBe(0);
    await expect(buildExperimentExport(STORY2, own)).rejects.toThrow(/Scene 1 has no saved illustration/);
    m.upload.mockClear();
    const res = await saveApprovedStory({ story: STORY2, storyId: own, userId: "B", storyType: "social" }, { toWebp: async (b) => b });
    expect(res).toMatchObject({ ok: true, imageCount: 0 });
    expect(m.upload).not.toHaveBeenCalled(); // nothing of A's is uploaded under B
  });
});

describe("cloud deletion cleanup under the ownership model", () => {
  it("clears only the matching story, invalidates its running work and keeps unrelated content", async () => {
    const { clearLocalCopy } = await import("@/lib/cloud-delete");
    await signIn("A");
    const id = seed("A", { approve: true });
    await pictures.saveIllustration(id, 1, await blob(), Date.now(), undefined, "A");
    await pictures.saveIllustration("unrelated", 1, await blob(), Date.now(), undefined, "A");
    const ticket = takeTicket(await currentAccount());
    await clearLocalCopy("some-other-story"); // deleting a different story touches nothing here
    expect(storyStore.getDraft()).not.toBeNull();
    expect(await raw(id, 1)).toMatchObject({ owner: "A" });
    expect(await ticketValid(ticket)).toBe(true);
    await clearLocalCopy(id);
    expect(storyStore.getDraft()).toBeNull();
    expect(storyStore.getApproved()).toBeNull();
    expect(storyStore.rawDraftId()).toBeNull();
    expect(await raw(id, 1)).toBeUndefined();
    expect(await raw("unrelated", 1)).toMatchObject({ owner: "A" });
    expect(storyStore.getInputs()).toMatchObject({ situation: SECRET }); // the parent's answers are not part of the deleted story
    expect(storyStore.getOwner()).toBe("A");
    expect(await ticketValid(ticket)).toBe(false); // a save, picture or export started for the deleted draft stops
  });
});
