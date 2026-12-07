// Age propagation regression tests (M5.7B.2). Tests only: no app code was changed for them.
// The real form, Parent review page, validation, server-side guard and prompt builder run together.
// Only the sign-in session, the quota answer and the network call to the AI provider are replaced,
// so every assertion about "what the AI receives" reads the actual outgoing request body.
// Not covered here: the createServerFn transport itself (a stand-in applies the same schema), and
// whether the model follows the age guidance (needs real generations).
import { Blob as NodeBlob } from "node:buffer";
globalThis.Blob = NodeBlob as unknown as typeof Blob;
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";

const USER = "11111111-1111-4111-8111-111111111111";
const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const session = { access_token: "t", user: { id: "11111111-1111-4111-8111-111111111111" } };
  return { supabase: { auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } } };
});
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: m.rpc } }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
// Stand-in for the RPC transport only: the same schema as the real validator, then the real guard.
vi.mock("@/lib/story.functions", () => ({
  generateStory: async ({ data }: { data: unknown }) => {
    const { storyInputSchema } = await import("@/lib/story-schema");
    const { generateStoryForUser } = await import("@/lib/ai-guard.server");
    return generateStoryForUser(storyInputSchema.parse(data), "11111111-1111-4111-8111-111111111111");
  },
}));
vi.mock("@/lib/illustration.functions", () => ({ generateSceneIllustration: async () => ({ ok: false, error: "not used" }) }));

import { Route as FormRoute } from "@/routes/index";
import { Route as ReviewRoute } from "@/routes/review";
import { generateStoryForUser } from "@/lib/ai-guard.server";
import { storyInputSchema } from "@/lib/story-schema";
import { systemFor } from "@/lib/story-ai.server";
import { storyStore } from "@/lib/story-store";

const AGES = [5, 6, 7, 8] as const;
const TYPES = ["social", "discover"] as const;
const LANGS = ["en", "ru"] as const;
const COMBOS = TYPES.flatMap((storyType) => LANGS.flatMap((language) => AGES.map((age) => [storyType, language, age] as const)));

/** What a provider would stream back. `extra` lets a test plant misleading age fields in the AI's answer. */
function aiAnswer(extra: Record<string, unknown> = {}) {
  const story = {
    title: "Synthetic title",
    scenes: Array.from({ length: 6 }, (_, i) => ({ id: i + 1, text: `Synthetic scene ${i + 1}`, illustration: { emoji: "🙂", caption: "c", tone: 1 } })),
    discussionQuestions: ["a?", "b?", "c?"],
    ...extra,
  };
  return `data: ${JSON.stringify({ type: "response.output_text.delta", delta: JSON.stringify(story) })}\n\ndata: [DONE]\n\n`;
}

let fetchMock: ReturnType<typeof vi.fn>;
/** The request body of the n-th call to the AI provider. */
function sent(n = 0): { instructions: string; input: { role: string; content: string }[] } {
  const init = fetchMock.mock.calls[n]?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body));
}
const userMessage = (n = 0) => sent(n).input[0]?.content ?? "";
const ageLines = (text: string) => text.split("\n").filter((l) => /^Child age:/.test(l));

beforeEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
  process.env["LOVABLE_API_KEY"] = "test-key";
  m.rpc.mockResolvedValue({ data: "ok", error: null });
  fetchMock = vi.fn(async () => new Response(aiAnswer(), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  globalThis.URL.createObjectURL = vi.fn(() => "blob:test/1");
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("the selected age reaches the AI user message", () => {
  it.each(COMBOS)("%s / %s / age %i", async (storyType, language, age) => {
    const input = storyInputSchema.parse({ age, language, situation: "Synthetic situation", goal: "", storyType });
    const res = await generateStoryForUser(input, USER);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const msg = userMessage();
    expect(ageLines(msg)).toEqual([`Child age: ${age}`]); // exactly one age line, with the selected age
    expect(msg).toContain(`Language: ${language === "ru" ? "Russian" : "English"}`);
    expect(msg).toContain(storyType === "discover" ? "Topic or question (from parent): Synthetic situation" : "Situation (from parent): Synthetic situation");
    expect(sent().input).toHaveLength(1);
    // The instructions depend on the story type only; the age travels in the user message.
    expect(sent().instructions).toBe(systemFor(storyType));
    expect(res).toMatchObject({ ok: true, story: { childAge: age, language } });
  });

  it("covers all 16 combinations", () => {
    expect(COMBOS).toHaveLength(16);
  });
});

describe("server-side age validation", () => {
  const base = { language: "en", situation: "x" };
  it.each(AGES)("accepts age %i unchanged", (age) => {
    expect(storyInputSchema.parse({ ...base, age }).age).toBe(age);
  });
  it.each([
    ["below the range", 4], ["above the range", 9], ["zero", 0], ["negative", -6],
    ["fractional", 6.5], ["fractional just inside", 5.01], ["text", "6"], ["text with unit", "6 years"],
    ["null", null], ["boolean", true], ["list", [6]], ["object", { value: 6 }],
    ["not a number", Number.NaN], ["infinite", Number.POSITIVE_INFINITY],
  ])("rejects %s", (_name, age) => {
    expect(storyInputSchema.safeParse({ ...base, age }).success).toBe(false);
  });
  it("rejects a missing age instead of filling one in", () => {
    const r = storyInputSchema.safeParse(base);
    expect(r.success).toBe(false);
    expect(storyInputSchema.safeParse({ ...base, age: undefined }).success).toBe(false);
  });
});

describe("returned story metadata", () => {
  it.each(AGES)("childAge is the validated request age %i, not what the AI says", async (age) => {
    const lie = age === 5 ? 8 : 5;
    fetchMock.mockImplementation(async () => new Response(aiAnswer({ childAge: lie, age: lie, title: `A story for a ${lie}-year-old` }), { status: 200 }));
    const res = await generateStoryForUser(storyInputSchema.parse({ age, language: "en", situation: "x" }), USER);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.story.childAge).toBe(age);
    expect(res.story).not.toHaveProperty("age");
  });
});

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

/** Fill the real Home form, pick an age, submit, and wait for Parent review. */
async function createFromForm(age: number, opts: { discover?: boolean; lang?: "en" | "ru" } = {}) {
  open("/");
  if (opts.discover) fireEvent.click(await screen.findByRole("button", { name: /Explore & Discover/ }));
  const topic = await screen.findByPlaceholderText(opts.discover ? /What would your child like to understand/ : /What happened/);
  const select = screen.getByLabelText("Child's age") as HTMLSelectElement;
  expect(select.value).toBe("6"); // the starting value the test must not end up sending
  fireEvent.change(select, { target: { value: String(age) } });
  if (opts.lang) fireEvent.change(screen.getByLabelText("Language"), { target: { value: opts.lang } });
  fireEvent.change(topic, { target: { value: "Synthetic situation" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });
  await screen.findByText("Parent review");
}

describe("Home form", () => {
  it("offers exactly ages 5 to 8", async () => {
    open("/");
    await screen.findByPlaceholderText(/What happened/);
    const select = screen.getByLabelText("Child's age") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["5", "6", "7", "8"]);
  });

  it.each([5, 7, 8])("submits the selected age %i, not the starting 6", async (age) => {
    await createFromForm(age);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ageLines(userMessage())).toEqual([`Child age: ${age}`]);
    expect(storyStore.getInputs()).toMatchObject({ age });
    expect(storyStore.getDraft()).toMatchObject({ childAge: age });
  });

  it("submits the selected age for Explore & Discover in Russian", async () => {
    await createFromForm(8, { discover: true, lang: "ru" });
    expect(ageLines(userMessage())).toEqual(["Child age: 8"]);
    expect(userMessage()).toContain("Language: Russian");
    expect(sent().instructions).toBe(systemFor("discover"));
    expect(storyStore.getDraft()).toMatchObject({ childAge: 8, language: "ru" });
  });

  it("still submits 6 when the parent leaves the age untouched", async () => {
    open("/");
    fireEvent.change(await screen.findByPlaceholderText(/What happened/), { target: { value: "Synthetic situation" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create My Story" })); });
    await screen.findByText("Parent review");
    expect(ageLines(userMessage())).toEqual(["Child age: 6"]);
  });
});

describe("Regenerate", () => {
  it.each([5, 7, 8])("resubmits the saved age %i after a normal create", async (age) => {
    await createFromForm(age);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Regenerate" })); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled());
    expect(ageLines(userMessage(1))).toEqual([`Child age: ${age}`]);
    expect(userMessage(1)).toBe(userMessage(0)); // same answers both times
    expect(storyStore.getInputs()).toMatchObject({ age });
    expect(storyStore.getDraft()).toMatchObject({ childAge: age });
  });
});
