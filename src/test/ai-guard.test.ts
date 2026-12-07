import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  storyText: vi.fn(),
  plan: vi.fn(),
  img: vi.fn(),
  edit: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: m.rpc } }));
vi.mock("@/lib/story-ai.server", () => ({
  StoryAiError: class extends Error { constructor(public userMessage: string) { super(userMessage); } },
  generateStoryText: m.storyText,
}));
vi.mock("@/lib/illustration-ai.server", () => ({
  IllustrationError: class extends Error { constructor(public userMessage: string) { super(userMessage); } },
  planScene: m.plan,
  buildImagePrompt: () => "prompt",
  generateSceneImage: m.img,
  generateSceneImageWithReference: m.edit,
}));

import { generateIllustrationForUser, generateStoryForUser, reserveQuota } from "@/lib/ai-guard.server";
import { storyInputSchema } from "@/lib/story-schema";
import { illustrationInputSchema } from "@/lib/illustration-schema";

const USER = "11111111-1111-4111-8111-111111111111";
const storyIn = storyInputSchema.parse({ age: 6, language: "en", situation: "Sharing toys" });
const illIn = illustrationInputSchema.parse({ title: "T", childAge: 6, scenes: ["a"], caption: "c", tone: 1 });
const goodStory = JSON.stringify({
  title: "T",
  scenes: Array.from({ length: 6 }, (_, i) => ({ id: i, text: "x", illustration: { emoji: "🙂", caption: "c", tone: 1 } })),
  discussionQuestions: ["a?", "b?"],
});
const providerCalls = () => m.storyText.mock.calls.length + m.plan.mock.calls.length + m.img.mock.calls.length + m.edit.mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  process.env["LOVABLE_API_KEY"] = "test-key";
  m.rpc.mockResolvedValue({ data: "ok", error: null });
  m.storyText.mockResolvedValue(goodStory);
  m.plan.mockResolvedValue({ characters: [], direction: "d" });
  m.img.mockResolvedValue("data:image/png;base64,AA");
  m.edit.mockResolvedValue("data:image/png;base64,BB");
});

describe("quota reservation", () => {
  it("reserves with the verified user id and the right kind", async () => {
    await generateStoryForUser(storyIn, USER);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("reserve_ai_quota", { _user: USER, _kind: "story" });
  });
  it("ignores any user id smuggled in the input", async () => {
    await generateStoryForUser({ ...storyIn, userId: "evil" } as never, USER);
    expect(m.rpc.mock.calls[0]![1]._user).toBe(USER);
  });
  it.each([
    ["user_limit", "limit_reached"],
    ["global_limit", "unavailable"],
  ])("%s denies before any provider call", async (data, code) => {
    m.rpc.mockResolvedValue({ data, error: null });
    expect(await generateStoryForUser(storyIn, USER)).toMatchObject({ ok: false, code });
    expect(await generateIllustrationForUser(illIn, USER)).toMatchObject({ ok: false, code });
    expect(providerCalls()).toBe(0);
  });
  it.each([
    ["rpc error", { data: null, error: { code: "42501" } }],
    ["unexpected value", { data: "yes", error: null }],
    ["missing response", { data: null, error: null }],
  ])("fails closed on %s", async (_n, r) => {
    m.rpc.mockResolvedValue(r);
    expect(await generateStoryForUser(storyIn, USER)).toMatchObject({ ok: false, code: "unavailable" });
    expect(await generateIllustrationForUser(illIn, USER)).toMatchObject({ ok: false, code: "unavailable" });
    expect(providerCalls()).toBe(0);
  });
  it("fails closed when the rpc throws or the user id is empty", async () => {
    m.rpc.mockRejectedValue(new Error("network"));
    expect(await reserveQuota(USER, "story")).toBe("error");
    expect(await reserveQuota("", "story")).toBe("error");
    expect(await generateStoryForUser(storyIn, "")).toMatchObject({ ok: false, code: "unavailable" });
    expect(providerCalls()).toBe(0);
  });
});

describe("generation after a successful reservation", () => {
  it("story: one reservation, one provider call, story returned", async () => {
    const r = await generateStoryForUser(storyIn, USER);
    expect(r.ok).toBe(true);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.storyText).toHaveBeenCalledTimes(1);
  });
  it("illustration: one reservation covers planning and image", async () => {
    const r = await generateIllustrationForUser(illIn, USER);
    expect(r.ok).toBe(true);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("reserve_ai_quota", { _user: USER, _kind: "illustration" });
    expect(m.plan).toHaveBeenCalledTimes(1);
    expect(m.img).toHaveBeenCalledTimes(1);
  });
  it("illustration with reference: one reservation covers planning and edit", async () => {
    const ref = illustrationInputSchema.parse({ ...illIn, sceneIndex: 1, referenceImage: "data:image/jpeg;base64,AA" });
    await generateIllustrationForUser(ref, USER);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.plan).toHaveBeenCalledTimes(1);
    expect(m.edit).toHaveBeenCalledTimes(1);
  });
  it("provider failure is reported and never refunds or re-reserves", async () => {
    m.storyText.mockRejectedValue(new Error("boom"));
    m.img.mockRejectedValue(new Error("boom"));
    expect((await generateStoryForUser(storyIn, USER)).ok).toBe(false);
    expect((await generateIllustrationForUser(illIn, USER)).ok).toBe(false);
    expect(m.rpc).toHaveBeenCalledTimes(2);
    expect(m.rpc.mock.calls.every((c) => c[0] === "reserve_ai_quota")).toBe(true);
  });
});

describe("input validation happens before the handler", () => {
  it("rejects invalid inputs at the validator", () => {
    expect(() => storyInputSchema.parse({ age: 3, language: "en", situation: "x" })).toThrow();
    expect(() => storyInputSchema.parse({ age: 6, language: "de", situation: "x" })).toThrow();
    expect(() => illustrationInputSchema.parse({ ...illIn, sceneIndex: 2 })).toThrow();
  });
});
