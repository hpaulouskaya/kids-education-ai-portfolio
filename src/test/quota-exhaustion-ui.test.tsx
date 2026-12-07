// Mocked UI validation of quota denials (M5.6D.3b). The real create form, Parent Review page, picture cards
// and server-side guard run together; only the database reservation answer and the AI providers are mocked.
// This proves app behaviour for each answer, not that the live database returns those answers
// (that was covered by internal live tests, not included in this portfolio edition).
import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";

const USER = "11111111-1111-4111-8111-111111111111";
const m = vi.hoisted(() => ({ rpc: vi.fn(), storyText: vi.fn(), plan: vi.fn(), img: vi.fn(), edit: vi.fn() }));
// Signed-in parent; the pages now wait for the session before reading browser-kept content (M5.7A.3).
vi.mock("@/integrations/supabase/client", () => {
  const session = { access_token: "t", user: { id: "11111111-1111-4111-8111-111111111111" } };
  return { supabase: { auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } } };
});
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: m.rpc } }));
vi.mock("@/lib/story-ai.server", () => ({ StoryAiError: class extends Error {}, generateStoryText: m.storyText }));
vi.mock("@/lib/illustration-ai.server", () => ({
  IllustrationError: class extends Error {}, planScene: m.plan, buildImagePrompt: () => "p",
  generateSceneImage: m.img, generateSceneImageWithReference: m.edit,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
// Stand-ins for the RPC transport only: same validation, then the real guard with a fixed signed-in user.
vi.mock("@/lib/story.functions", () => ({
  generateStory: async ({ data }: { data: unknown }) => {
    const { storyInputSchema } = await import("@/lib/story-schema");
    const { generateStoryForUser } = await import("@/lib/ai-guard.server");
    return generateStoryForUser(storyInputSchema.parse(data), "11111111-1111-4111-8111-111111111111");
  },
}));
vi.mock("@/lib/illustration.functions", () => ({
  generateSceneIllustration: async ({ data }: { data: unknown }) => {
    const { illustrationInputSchema } = await import("@/lib/illustration-schema");
    const { generateIllustrationForUser } = await import("@/lib/ai-guard.server");
    return generateIllustrationForUser(illustrationInputSchema.parse(data), "11111111-1111-4111-8111-111111111111");
  },
}));

import { Route as FormRoute } from "@/routes/index";
import { Route as ReviewRoute } from "@/routes/review";
import { aiAccessMessage } from "@/lib/ai-access";
import { mockStory } from "@/data/mockStory";
import { storyStore } from "@/lib/story-store";
import * as pictures from "@/lib/illustration-store";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const providerCalls = () => m.storyText.mock.calls.length + m.plan.mock.calls.length + m.img.mock.calls.length + m.edit.mock.calls.length;

// Each case: what the quota database answers -> the access code the parent should see.
const DENIALS = [
  ["personal limit reached", () => m.rpc.mockResolvedValue({ data: "user_limit", error: null }), "limit_reached"],
  ["global limit reached", () => m.rpc.mockResolvedValue({ data: "global_limit", error: null }), "unavailable"],
  ["quota service returns an error", () => m.rpc.mockResolvedValue({ data: null, error: { code: "57P01" } }), "unavailable"],
  ["quota service unreachable", () => m.rpc.mockRejectedValue(new Error("network")), "unavailable"],
] as const;
const LANGS = ["en", "ru"] as const;
const CASES = DENIALS.flatMap(([name, arrange, code]) => LANGS.map((lang) => [name, lang, arrange, code] as const));

function open(path: "/" | "/review") {
  const root = createRootRoute({ component: Outlet });
  const page = (p: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path: p, component });
  const tree = root.addChildren([
    page("/", FormRoute.options.component as () => React.ReactNode),
    page("/review", ReviewRoute.options.component as () => React.ReactNode),
    page("/story", () => <p>reader page</p>),
    page("/auth", () => <p>auth page</p>),
  ]);
  render(<RouterProvider router={createRouter({ routeTree: tree, history: createMemoryHistory({ initialEntries: [path] }) }) as never} />);
}

beforeEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  process.env["LOVABLE_API_KEY"] = "test-key";
  let n = 0;
  globalThis.URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("create form when story generation is denied", () => {
  it.each(CASES)("%s (%s): right message, no AI call, answers kept", async (_n, lang, arrange, code) => {
    arrange();
    open("/");
    const topic = await screen.findByPlaceholderText(/What happened/);
    fireEvent.change(topic, { target: { value: "Sharing toys with a friend" } });
    fireEvent.change(screen.getByPlaceholderText(/What would you like your child to learn/), { target: { value: "Taking turns" } });
    fireEvent.change(screen.getByDisplayValue("English"), { target: { value: lang } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(aiAccessMessage("story", code, lang));
    expect(screen.queryByRole("status")).toBeNull(); // not the sign-in note
    expect(screen.queryByRole("link", { name: /Sign in|Войти/ })).toBeNull();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("reserve_ai_quota", { _user: USER, _kind: "story" });
    expect(providerCalls()).toBe(0);
    // Still on the form with everything typed, and saved for later.
    expect((topic as HTMLTextAreaElement).value).toBe("Sharing toys with a friend");
    expect(storyStore.getInputs()).toMatchObject({ situation: "Sharing toys with a friend", goal: "Taking turns", language: lang });
    expect(storyStore.getDraft()).toBeNull();
    expect(screen.getByRole("button", { name: "Create My Story" })).toBeEnabled();
  });

  it("the ready-made example still opens after a denial (no generation involved)", async () => {
    m.rpc.mockResolvedValue({ data: "user_limit", error: null });
    open("/");
    fireEvent.change(await screen.findByPlaceholderText(/What happened/), { target: { value: "Sharing" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });
    await screen.findByRole("alert");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Explore an Example Story" })); });
    expect(await screen.findByText("Parent review")).toBeTruthy();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(providerCalls()).toBe(0);
  });
});

describe("Parent Review when generation is denied", () => {
  async function openReview(lang: "en" | "ru") {
    storyStore.setInputs({ age: 6, language: lang, situation: "Sharing toys", goal: "", storyType: "social" });
    storyStore.setDraft({ ...mockStory, language: lang });
    const draftId = storyStore.getDraftId()!;
    await pictures.saveIllustration(draftId, 1, await pictures.dataUrlToBlob(PNG), 1000, { characters: [] });
    open("/review");
    await screen.findByRole("img", { name: /Illustration for scene 1/ });
    return draftId;
  }
  async function expectIntact(draftId: string) {
    expect(storyStore.getDraft()).toMatchObject({ title: mockStory.title });
    expect(storyStore.getDraftId()).toBe(draftId);
    expect(screen.getByRole("heading", { name: mockStory.title })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Illustration for scene 1/ })).toBeTruthy();
    expect((await pictures.loadIllustration(draftId, 1, USER))?.createdAt).toBe(1000); // the draft and its picture now belong to the signed-in parent
    expect(providerCalls()).toBe(0);
  }

  it.each(CASES)("Regenerate, %s (%s): message shown, draft and picture kept", async (_n, lang, arrange, code) => {
    arrange();
    const draftId = await openReview(lang);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Regenerate" })); });
    expect((await screen.findByRole("alert")).textContent).toBe(aiAccessMessage("story", code, lang));
    expect(m.rpc).toHaveBeenCalledWith("reserve_ai_quota", { _user: USER, _kind: "story" });
    await expectIntact(draftId);
  });

  it.each(CASES)("new picture, %s (%s): message shown, nothing saved or replaced", async (_n, lang, arrange, code) => {
    arrange();
    const draftId = await openReview(lang);
    const save = vi.spyOn(pictures, "saveIllustration");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try another illustration" })); });
    expect((await screen.findByRole("alert")).textContent).toBe(aiAccessMessage("illustration", code, lang));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("reserve_ai_quota", { _user: USER, _kind: "illustration" });
    expect(save).not.toHaveBeenCalled();
    expect(await pictures.loadIllustration(draftId, 2, USER)).toBeNull();
    await expectIntact(draftId);
  });

  it("after a denial the parent can still approve and read the existing story", async () => {
    m.rpc.mockResolvedValue({ data: "user_limit", error: null });
    await openReview("en");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Regenerate" })); });
    await screen.findByRole("alert");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Approve & Read" })); });
    expect(await screen.findByText("reader page")).toBeTruthy();
    expect(storyStore.getApproved()).toMatchObject({ title: mockStory.title });
    await waitFor(() => expect(providerCalls()).toBe(0));
  });
});

describe("quota checks stay inside generation", () => {
  it("only the two generation paths reference the quota guard", async () => {
    const files = import.meta.glob("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const users = Object.entries(files)
      .filter(([p, src]) => !p.includes("/test/") && !p.endsWith("ai-guard.server.ts") && !p.endsWith("/types.ts") && /ai-guard\.server|reserve_ai_quota/.test(src))
      .map(([p]) => p.replace("/src/", "")).sort();
    expect(users).toEqual(["lib/illustration.functions.ts", "lib/story.functions.ts"]);
  });
});
