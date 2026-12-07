// @vitest-environment node
// Early size checks that run before Zod 3 walks a list (GHSA-mrhx-c7xc-m3w5). Synthetic data only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { z } from "zod";

const m = vi.hoisted(() => ({ rpc: vi.fn(), plan: vi.fn(), img: vi.fn(), edit: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: m.rpc } }));
vi.mock("@/lib/illustration-ai.server", () => ({
  IllustrationError: class extends Error { constructor(public userMessage: string) { super(userMessage); } },
  planScene: m.plan,
  buildImagePrompt: () => "prompt",
  generateSceneImage: m.img,
  generateSceneImageWithReference: m.edit,
}));

import {
  illustrationInputSchema, oversizedIllustrationList, parseIllustrationInput,
  MAX_ILLUSTRATION_CHARACTERS, MAX_ILLUSTRATION_SCENES,
} from "@/lib/illustration-schema";
import { generateIllustrationForUser } from "@/lib/ai-guard.server";
import { getSharedStoryForToken, storedStoryOversized, type RecipientDeps } from "@/lib/share-recipient.server";
import { generateShareToken, hashShareToken } from "@/lib/share-token.server";

const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

/** A list of `n` items that counts every element read. Reading `.length` is free. */
function counted(n: number, fill: unknown = 0) {
  const state = { reads: 0 };
  const list = new Proxy(Array(n).fill(fill), {
    get(t, p, r) { if (typeof p === "string" && /^\d+$/.test(p)) state.reads++; return Reflect.get(t, p, r); },
  });
  return { list, state };
}
const HUGE = 200_000;
const CH = { name: "Mia", approximateAge: "6", hairstyle: "braids", hairColor: "brown", clothing: "red coat", distinctiveDetail: "yellow scarf" };
const base = { title: "T", childAge: 6, scenes: ["a"], caption: "c", tone: 1 as const };
const USER = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  process.env["LOVABLE_API_KEY"] = "test-key";
  m.rpc.mockResolvedValue({ data: "ok", error: null });
  m.plan.mockResolvedValue({ characters: [], direction: "d" });
  m.img.mockResolvedValue("data:image/png;base64,AA");
});

describe("picture input: early size check", () => {
  it("the limits are the schema's own limits", () => {
    expect(MAX_ILLUSTRATION_SCENES).toBe(6);
    expect(MAX_ILLUSTRATION_CHARACTERS).toBe(4);
  });

  it("accepts valid input at the limits, with the same result as the schema", () => {
    const atLimit = {
      ...base, scenes: Array.from({ length: 6 }, () => "a".repeat(1000)), characters: Array.from({ length: 4 }, () => CH),
      sceneIndex: 5, referenceImage: "data:image/jpeg;base64,AA", previousDirection: "x".repeat(2000),
    };
    expect(oversizedIllustrationList(atLimit)).toBeNull();
    expect(parseIllustrationInput(atLimit)).toEqual(illustrationInputSchema.parse(atLimit));
    expect(parseIllustrationInput(base)).toEqual(illustrationInputSchema.parse(base));
  });

  it.each([
    ["scenes", 7, { ...base, scenes: Array(7).fill("a") }],
    ["characters", 5, { ...base, characters: Array(5).fill(CH) }],
  ])("one item over the %s limit is rejected with a single too_big issue", (field, _n, input) => {
    let err: unknown;
    try { parseIllustrationInput(input); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(z.ZodError);
    const issues = (err as z.ZodError).issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "too_big", path: [field] });
  });

  it.each(["scenes", "characters"] as const)("a huge %s list is rejected without reading any element", (field) => {
    const { list, state } = counted(HUGE);
    const schemaSpy = vi.spyOn(illustrationInputSchema, "parse");
    let err: unknown;
    try { parseIllustrationInput({ ...base, [field]: list }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(z.ZodError);
    expect((err as z.ZodError).issues).toHaveLength(1);
    expect(state.reads).toBe(0);
    expect(schemaSpy).not.toHaveBeenCalled();
    schemaSpy.mockRestore();
  });

  it("control: the schema alone does walk a huge list (the behaviour the check prevents)", () => {
    const { list, state } = counted(20_000);
    const r = illustrationInputSchema.safeParse({ ...base, scenes: list });
    expect(r.success).toBe(false);
    expect(state.reads).toBeGreaterThanOrEqual(20_000);
  });

  it.each([
    ["undefined", undefined], ["null", null], ["a string", "x"], ["a number", 7], ["an empty object", {}],
    ["a bare array", [1, 2, 3]], ["scenes as text", { ...base, scenes: "abc" }], ["scenes as object", { ...base, scenes: { length: 9e9 } }],
    ["characters as null", { ...base, characters: null }], ["empty scenes", { ...base, scenes: [] }],
  ])("malformed input (%s) is left to the schema and fails as before", (_label, input) => {
    expect(oversizedIllustrationList(input)).toBeNull();
    expect(() => parseIllustrationInput(input)).toThrow(z.ZodError);
    expect(illustrationInputSchema.safeParse(input).success).toBe(false);
  });

  it("a rejected request reserves no quota and calls no provider", async () => {
    const run = async (d: unknown) => generateIllustrationForUser(parseIllustrationInput(d), USER);
    for (const bad of [{ ...base, scenes: counted(HUGE).list }, { ...base, characters: counted(HUGE).list }, { ...base, scenes: Array(7).fill("a") }, null]) {
      await expect(run(bad)).rejects.toBeInstanceOf(z.ZodError);
    }
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.plan.mock.calls.length + m.img.mock.calls.length + m.edit.mock.calls.length).toBe(0);
    // Positive control: valid input still reserves exactly once and reaches the provider.
    expect((await run(base)).ok).toBe(true);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.plan).toHaveBeenCalledTimes(1);
  });

  it("the server function validates through the early check", () => {
    const src = readFileSync("src/lib/illustration.functions.ts", "utf8");
    expect(src).toContain(".inputValidator((d: unknown) => parseIllustrationInput(d))");
    expect(src).not.toContain("illustrationInputSchema.parse");
    expect(src.indexOf(".middleware([requireSupabaseAuth])")).toBeLessThan(src.indexOf(".inputValidator("));
  });
});

const OWNER = "aaaaaaaa-0000-4000-8000-000000000001", STORY = "11111111-2222-4333-8444-555555555555";
const scene = (i: number, extra: Record<string, unknown> = {}) => ({ id: i, text: `Scene ${i}`, illustration: { emoji: "🐻", caption: `cap ${i}`, tone: 2 }, ...extra });
const stored = (over: Record<string, unknown> = {}) => ({
  title: "Synthetic story", language: "en",
  scenes: [1, 2, 3, 4, 5, 6].map((i) => scene(i, { labels: Array.from({ length: 10 }, (_, k) => `label ${k}`) })),
  discussionQuestions: Array.from({ length: 10 }, (_, k) => `Question ${k}?`),
  ...over,
});

async function open(story: unknown) {
  const token = generateShareToken();
  const hash = await hashShareToken(token);
  const deps: RecipientDeps = {
    resolve: async (h) => ({ data: h === hash ? [{ story_id: STORY, owner_id: OWNER }] : [], error: null }),
    loadStory: async () => ({ data: story, error: null }),
    listFolder: vi.fn(async () => ({ data: [], error: null })),
    signUrls: vi.fn(async () => ({ data: [], error: null })),
  };
  return { result: await getSharedStoryForToken(deps, token), deps };
}

describe("shared story: early size check on stored content", () => {
  it("valid stored content at every limit still opens", async () => {
    expect(storedStoryOversized(stored())).toBe(false);
    const { result } = await open(stored());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.story.scenes).toHaveLength(6);
    expect(result.story.scenes[0]!.labels).toHaveLength(10);
    expect(result.story.discussionQuestions).toHaveLength(10);
  });

  it.each([
    ["scenes", () => stored({ scenes: counted(HUGE) })],
    ["discussion questions", () => stored({ discussionQuestions: counted(HUGE) })],
    ["labels inside a scene", () => { const c = counted(HUGE); return stored({ scenes: [scene(1), scene(2, { labels: c.list })], _c: c }); }],
  ])("huge %s → unavailable, with no element read and nothing listed or signed", async (_label, build) => {
    const raw = build() as Record<string, unknown>;
    const counters: { reads: number }[] = [];
    for (const k of ["scenes", "discussionQuestions"]) {
      const v = raw[k] as { list?: unknown; state?: { reads: number } };
      if (v && v.state) { counters.push(v.state); raw[k] = v.list; }
    }
    const extra = raw["_c"] as { state: { reads: number } } | undefined;
    if (extra) { counters.push(extra.state); delete raw["_c"]; }
    expect(counters).toHaveLength(1);
    expect(storedStoryOversized(raw)).toBe(true);
    const { result, deps } = await open(raw);
    expect(result).toEqual({ status: "unavailable" });
    expect(counters[0]!.reads).toBe(0);
    expect(deps.listFolder).not.toHaveBeenCalled();
    expect(deps.signUrls).not.toHaveBeenCalled();
  });

  it.each([
    ["7 scenes", stored({ scenes: [1, 2, 3, 4, 5, 6, 7].map((i) => scene(i)) })],
    ["11 questions", stored({ discussionQuestions: Array(11).fill("q?") })],
    ["11 labels", stored({ scenes: [scene(1, { labels: Array(11).fill("l") })] })],
  ])("one over the limit (%s) → unavailable, as before", async (_label, story) => {
    expect(storedStoryOversized(story)).toBe(true);
    expect((await open(story)).result).toEqual({ status: "unavailable" });
  });

  it.each([
    ["a string", "x"], ["a number", 5], ["an array", [1, 2]], ["an empty object", {}], ["scenes as text", stored({ scenes: "abc" })],
    ["scene entries that are not objects", stored({ scenes: [null, 5, "x"] })], ["labels as text", stored({ scenes: [scene(1, { labels: "abc" })] })],
  ])("malformed stored content (%s) never throws and is unavailable", async (_label, story) => {
    expect(storedStoryOversized(story)).toBe(false);
    expect((await open(story)).result).toEqual({ status: "unavailable" });
  });

  it("the recipient error reveals nothing: fixed status only, and the log carries no content", async () => {
    errorLog.mockClear();
    const { result } = await open(stored({ title: "PRIVATE TITLE", discussionQuestions: Array(5000).fill("PRIVATE QUESTION") }));
    expect(result).toEqual({ status: "unavailable" });
    expect(Object.keys(result)).toEqual(["status"]);
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).toContain("story shape");
    expect(logged).not.toContain("PRIVATE");
    expect(logged).not.toContain(STORY);
    expect(logged).not.toContain(OWNER);
  });
});
