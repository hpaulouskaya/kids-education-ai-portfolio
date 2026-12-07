// Built-in example story: opens without sign-in, shows its six permanent pictures, never calls the AI and never
// reaches the cloud; asks before replacing unsaved generated work. Mocked session, mocked AI transport and a fake
// cloud that records every request. No paid calls.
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

import { EXAMPLE_NOTICE } from "@/components/ExampleStoryNotice";
import { exampleSceneImages, goldenExampleStory } from "@/data/goldenExampleStory";
import { mockStory } from "@/data/mockStory";
import * as pictures from "@/lib/illustration-store";
import { ANON, storyStore } from "@/lib/story-store";
import { routeTree } from "@/routeTree.gen";

const as = (id: string) => ({ user: { id } });
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const INPUTS = { age: 6, language: "en" as const, situation: "Synthetic worry about the dark", goal: "Feeling brave", storyType: "social" as const };
const signIn = (id: string | null) => act(async () => { m.setSession(id ? as(id) : null); });
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

async function open(path: string) {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }), context: { queryClient: new QueryClient() } });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}
/** A generated draft with one stored picture, written the way the app writes it. */
async function seedGenerated(owner: string) {
  storyStore.setInputs(INPUTS, owner);
  storyStore.setDraft(mockStory, owner, "ai");
  const id = storyStore.getDraftId()!;
  await pictures.saveIllustration(id, 1, await pictures.dataUrlToBlob(PNG), Date.now(), { characters: [] }, owner);
  return id;
}
async function clickExample() {
  const link = await screen.findByRole("button", { name: "Explore an Example Story" });
  await waitFor(() => expect(link).not.toBeDisabled());
  await act(async () => { fireEvent.click(link); });
}
const scenePictures = () => screen.getAllByRole("img", { name: /^Illustration for scene/ }) as HTMLImageElement[];
const noAi = () => { expect(m.gen).not.toHaveBeenCalled(); expect(m.draw).not.toHaveBeenCalled(); };

/** Parent review of the example, then Approve & Read and every Reader page. */
async function reviewAndRead() {
  expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
  expect(screen.getByText("Parent review")).toBeTruthy();
  expect(screen.getByRole("note").textContent).toBe(EXAMPLE_NOTICE);
  expect(scenePictures().map((i) => i.getAttribute("src"))).toEqual([1, 2, 3, 4, 5, 6].map((n) => exampleSceneImages[n]));
  // Example-only restrictions: nothing that generates, redraws or exports.
  expect(screen.queryByRole("button", { name: /Regenerate/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Preview scene|Try another illustration|Drawing/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Export/ })).toBeNull();
  expect(screen.queryByRole("link", { name: "Edit Inputs" })).toBeNull();
  expect(screen.getByRole("link", { name: "Create Your Own Story" })).toBeTruthy();

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Approve & Read" })); });
  expect(await screen.findByText("Scene 1 of 6")).toBeTruthy();
  expect(screen.getByRole("note").textContent).toBe(EXAMPLE_NOTICE);
  expect(screen.queryByText(/My Stories\.|Saving to My Stories|Saved to My Stories|Sign in to save/)).toBeNull();
  for (const sc of goldenExampleStory.scenes) {
    const img = (await screen.findByAltText(sc.illustration.caption)) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(exampleSceneImages[sc.id]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: sc.id === 6 ? "Questions" : "Next" })); });
  }
  expect(screen.getByText(goldenExampleStory.discussionQuestions[2]!)).toBeTruthy();
  expect(screen.getByRole("note").textContent).toBe(EXAMPLE_NOTICE);
}

beforeAll(async () => { await pictures.runCleanup(); });
beforeEach(() => {
  cleanup();
  vi.restoreAllMocks(); vi.clearAllMocks();
  sessionStorage.clear(); localStorage.clear();
  m.cloud.rows.clear(); m.cloud.calls.length = 0; m.cloud.hold = null; m.cloud.statusFails = false;
  m.setSession(null);
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("built-in example: reading it", () => {
  it("signed out: Home -> Parent review -> Approve & Read -> Reader with six permanent pictures, no AI and no cloud request", async () => {
    await open("/");
    await clickExample();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await reviewAndRead();
    expect([storyStore.getOwner(), storyStore.getSource()]).toEqual([ANON, "example"]);
    noAi();
    expect(m.cloud.calls).toEqual([]);
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("signed in: same flow, and nothing is checked against or saved to the account", async () => {
    await signIn("A");
    await open("/");
    await clickExample();
    await reviewAndRead();
    await tick();
    expect([storyStore.getOwner(), storyStore.getSource()]).toEqual(["A", "example"]);
    noAi();
    expect(m.cloud.calls).toEqual([]);
    expect(m.cloud.rows.size).toBe(0);
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("signed in, opening the Reader directly on an approved example still makes no cloud request", async () => {
    await signIn("A");
    storyStore.setDraft(goldenExampleStory, "A", "example");
    storyStore.approveDraft();
    await open("/story");
    expect(await screen.findByAltText(goldenExampleStory.scenes[0]!.illustration.caption)).toBeTruthy();
    await tick();
    expect(m.cloud.calls).toEqual([]);
  });

  it("an example started signed out stays unsaved after signing in", async () => {
    await open("/");
    await clickExample();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Approve & Read" })); });
    await screen.findByText("Scene 1 of 6");
    await signIn("A");
    await tick();
    expect(await screen.findByAltText(goldenExampleStory.scenes[0]!.illustration.caption)).toBeTruthy();
    expect(storyStore.getSource()).toBe("example");
    expect(m.cloud.calls).toEqual([]);
    noAi();
  });
});

describe("built-in example: protecting an existing draft", () => {
  it("signed out with a generated draft: asks first; cancelling keeps the story and its picture", async () => {
    const id = await seedGenerated(ANON);
    await open("/");
    await clickExample();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Your current story isn't saved to My Stories.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Keep my story" })); });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Create My Story" })).toBeTruthy(); // still on the form
    expect(storyStore.getDraft()?.title).toBe(mockStory.title);
    expect([storyStore.getDraftId(), storyStore.getSource(), storyStore.getOwner()]).toEqual([id, "ai", ANON]);
    expect(storyStore.getInputs()).toMatchObject(INPUTS);
    expect(await pictures.loadIllustration(id, 1, ANON)).not.toBeNull();
    expect(m.cloud.calls).toEqual([]); // signed out: nothing is looked up
  });

  it("confirming replaces the draft with the example under a new draft id", async () => {
    const id = await seedGenerated(ANON);
    await open("/");
    await clickExample();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Open the example" })); });
    expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
    expect(storyStore.getSource()).toBe("example");
    expect(storyStore.getDraftId()).not.toBe(id);
    expect(storyStore.getApproved()).toBeNull();
    expect(scenePictures()).toHaveLength(6);
    noAi();
    expect(m.cloud.calls).toEqual([]);
  });

  it("signed in with a generated story not in My Stories: asks first", async () => {
    await signIn("A");
    const id = await seedGenerated("A");
    await open("/");
    await clickExample();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(storyStore.getDraftId()).toBe(id);
    expect(m.cloud.calls.every((c) => c.op === "status" || c.op === "tombstone")).toBe(true); // read-only lookup
  });

  it("signed in, save status unknown: asks first", async () => {
    await signIn("A");
    await seedGenerated("A");
    m.cloud.statusFails = true;
    await open("/");
    await clickExample();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
  });

  it("signed in with a story already saved to My Stories: opens the example without asking", async () => {
    await signIn("A");
    const id = await seedGenerated("A");
    m.cloud.rows.set(id, { owner: "A", saved_at: "2026-01-01T00:00:00Z" });
    await open("/");
    await clickExample();
    expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(m.cloud.rows.get(id)).toEqual({ owner: "A", saved_at: "2026-01-01T00:00:00Z" });
    expect(m.cloud.calls.every((c) => c.op === "status" || c.op === "tombstone")).toBe(true);
  });

  it("another parent's hidden story: asks first, in neutral wording, without a cloud request", async () => {
    await seedGenerated("A"); // A's session ended without an explicit sign-out
    await open("/");
    await clickExample();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByText(mockStory.title)).toBeNull();
    expect(storyStore.getOwner()).toBe("A");
    expect(m.cloud.calls).toEqual([]);
  });

  it("no draft, or the example itself: opens straight away", async () => {
    storyStore.setInputs(INPUTS, ANON);
    storyStore.setDraft(goldenExampleStory, ANON, "example");
    await open("/");
    await clickExample();
    expect(await screen.findByRole("heading", { name: goldenExampleStory.title })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(storyStore.getInputs()).toMatchObject(INPUTS); // the parent's answers are kept
  });
});

describe("personalized stories are unchanged", () => {
  it("a generated draft keeps Regenerate, picture drawing and Edit Inputs, and shows no example notice or example picture", async () => {
    await signIn("A");
    await seedGenerated("A");
    await open("/review");
    expect(await screen.findByRole("heading", { name: mockStory.title })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit Inputs" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Try another illustration" })).toBeTruthy(); // scene 1 has a stored picture
    expect(screen.getAllByRole("button", { name: /Preview scene \d illustration/ })).toHaveLength(5);
    expect(screen.queryByText(EXAMPLE_NOTICE)).toBeNull();
    const example = Object.values(exampleSceneImages);
    for (const img of scenePictures()) expect(example).not.toContain(img.getAttribute("src"));
  });

  it("a generated, approved story is still saved to the signed-in parent's My Stories", async () => {
    await signIn("A");
    storyStore.setInputs(INPUTS, "A");
    storyStore.setDraft(mockStory, "A", "ai"); // no picture: converting one needs a real browser
    const id = storyStore.getDraftId()!;
    storyStore.approveDraft();
    await open("/story");
    expect(await screen.findByText("Saved to My Stories")).toBeTruthy();
    expect(m.cloud.rows.get(id)?.owner).toBe("A");
    expect(m.cloud.calls.map((c) => c.op)).toEqual(expect.arrayContaining(["insert", "finalize"]));
    expect(m.cloud.calls.every((c) => c.as === "A")).toBe(true);
    expect(screen.queryByText(EXAMPLE_NOTICE)).toBeNull();
  });

  it("a generated story still shows the sign-in-to-save card when signed out", async () => {
    await seedGenerated(ANON);
    storyStore.approveDraft();
    await open("/story");
    expect(await screen.findByRole("link", { name: "Sign in to save" })).toBeTruthy();
  });
});
