// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { getSharedStoryForToken, SIGNED_URL_TTL_SECONDS, type RecipientDeps } from "@/lib/share-recipient.server";
import { generateShareToken, hashShareToken } from "@/lib/share-token.server";
import { ownerCreateShare } from "@/lib/share-owner.server";
import { parseSharedStoryInput } from "@/lib/share-schema";

vi.spyOn(console, "error").mockImplementation(() => {});
const OWNER = "aaaaaaaa-0000-4000-8000-000000000001", STORY = "11111111-2222-4333-8444-555555555555", OTHER_STORY = "99999999-2222-4333-8444-555555555555";
const scene = (i: number, extra: Record<string, unknown> = {}) => ({ id: i, text: `Сцена ${i} — текст`, illustration: { emoji: "🐻", caption: `cap ${i}`, tone: 2, prompt: "SECRET PROMPT" }, ...extra });
const STORED = { title: "Тайна трёх помощников", childAge: 6, language: "ru", situation: "parent input", goal: "g", meta: { model: "x" },
  scenes: [1, 2, 3, 4, 5, 6].map((i) => scene(i, i === 2 ? { labels: ["Белки"] } : {})), discussionQuestions: ["Что такое белки?", "Why?"] };

function make(opts: { files?: string[]; resolve?: RecipientDeps["resolve"]; story?: unknown } = {}) {
  let token = generateShareToken();
  const state = { hash: "", active: true };
  const deps: RecipientDeps & { signed: string[][] } = {
    signed: [],
    resolve: opts.resolve ?? (async (h) => ({ data: state.active && h === state.hash ? [{ story_id: STORY, owner_id: OWNER }] : [], error: null })),
    loadStory: async (id, owner) => ({ data: id === STORY && owner === OWNER ? (opts.story ?? STORED) : null, error: null }),
    listFolder: async (prefix) => ({ data: prefix === `${OWNER}/${STORY}` ? (opts.files ?? [1, 2, 3, 4, 5, 6].map((n) => `scene-${n}.webp`)).map((name) => ({ name })) : [{ name: "scene-1.webp" }], error: null }),
    signUrls: async (paths, ttl) => { deps.signed.push(paths); expect(ttl).toBe(900); return { data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}?t=${ttl}`, error: null })), error: null }; },
    now: () => Date.parse("2026-01-01T00:00:00Z"),
  };
  return { deps, state, get token() { return token; }, setToken: (t: string) => (token = t), init: async () => { state.hash = await hashShareToken(token); } };
}

describe("token validation", () => {
  it.each([["missing", undefined], ["short", "a".repeat(42)], ["long", "a".repeat(44)], ["bad chars", "+".repeat(43)], ["padded", "a".repeat(42) + "="], ["number", 5]])("%s → unavailable without any privileged call", async (_n, t) => {
    const m = make(); const spy = vi.spyOn(m.deps, "resolve");
    expect(await getSharedStoryForToken(m.deps, t)).toEqual({ status: "unavailable" });
    expect(spy).not.toHaveBeenCalled();
  });
  it("input parser never throws and strips everything but the token", () => {
    expect(parseSharedStoryInput(undefined)).toEqual({ token: "" });
    expect(parseSharedStoryInput({ token: "x", storyId: STORY, ownerId: OWNER })).toEqual({ token: "x" });
  });
  it("unknown token → unavailable", async () => {
    const m = make(); await m.init();
    expect(await getSharedStoryForToken(m.deps, generateShareToken())).toEqual({ status: "unavailable" });
  });
  it("owner-created token hash matches what the recipient path hashes", async () => {
    let stored = "";
    const rpc = async (_f: string, a: any) => { stored = a._hash; return { data: [{ status: "created", share_id: "x", token_ciphertext: a._cipher }], error: null }; };
    const r: any = await ownerCreateShare({ rpc, keyHex: "0".repeat(64), origin: "http://localhost:8080" }, OWNER, STORY);
    expect(await hashShareToken(r.url.split("/s/")[1])).toBe(stored);
  });
});

describe("authorization", () => {
  it("active share succeeds; no key needed", async () => {
    const before = process.env["SHARE_TOKEN_KEY"]; delete process.env["SHARE_TOKEN_KEY"];
    const m = make(); await m.init();
    expect((await getSharedStoryForToken(m.deps, m.token)).status).toBe("ok");
    if (before !== undefined) process.env["SHARE_TOKEN_KEY"] = before;
  });
  it("revoked / old token after re-share / pending / deleted → unavailable (resolve returns nothing)", async () => {
    const m = make(); await m.init(); const old = m.token;
    m.state.active = false;
    expect(await getSharedStoryForToken(m.deps, old)).toEqual({ status: "unavailable" });
    m.setToken(generateShareToken()); m.state.active = true; await m.init();
    expect(await getSharedStoryForToken(m.deps, old)).toEqual({ status: "unavailable" });
    expect((await getSharedStoryForToken(m.deps, m.token)).status).toBe("ok");
  });
  it("database error fails closed", async () => {
    const m = make({ resolve: async () => ({ data: null, error: { code: "08006" } }) });
    expect(await getSharedStoryForToken(m.deps, m.token)).toEqual({ status: "error" });
    const m2 = make({ resolve: async () => { throw new Error("boom"); } });
    expect(await getSharedStoryForToken(m2.deps, m2.token)).toEqual({ status: "error" });
  });
});

describe("payload privacy", () => {
  it("exact key sets, Russian content kept, no internal data", async () => {
    const m = make(); await m.init();
    const r: any = await getSharedStoryForToken(m.deps, m.token);
    expect(Object.keys(r).sort()).toEqual(["expiresAt", "images", "status", "story"]);
    expect(Object.keys(r.story).sort()).toEqual(["discussionQuestions", "language", "scenes", "title"]);
    expect(Object.keys(r.story.scenes[0]).sort()).toEqual(["illustration", "position", "text"]);
    expect(Object.keys(r.story.scenes[1]).sort()).toEqual(["illustration", "labels", "position", "text"]);
    expect(Object.keys(r.story.scenes[0].illustration).sort()).toEqual(["caption", "emoji", "tone"]);
    expect(Object.keys(r.images[0]).sort()).toEqual(["position", "url"]);
    expect(r.story.title).toBe("Тайна трёх помощников");
    expect(r.story.scenes[0].text).toBe("Сцена 1 — текст");
    const json = JSON.stringify({ ...r, images: [] });
    for (const bad of ["childAge", "SECRET PROMPT", "parent input", "meta", OWNER, STORY, m.state.hash, m.token]) expect(json).not.toContain(bad);
  });
  it("English story passes; malformed stored story is unavailable", async () => {
    const m = make({ story: { ...STORED, title: "The Lost Kite", language: "en" } }); await m.init();
    expect((await getSharedStoryForToken(m.deps, m.token) as any).story.language).toBe("en");
    const bad = make({ story: { title: "x", scenes: [{ text: 1 }] } }); await bad.init();
    expect(await getSharedStoryForToken(bad.deps, bad.token)).toEqual({ status: "unavailable" });
  });
});

describe("images", () => {
  const run = async (files: string[]) => { const m = make({ files }); await m.init(); const r: any = await getSharedStoryForToken(m.deps, m.token); return { r, m }; };
  it("six images, 900 s lifetime, expiresAt", async () => {
    const { r } = await run([1, 2, 3, 4, 5, 6].map((n) => `scene-${n}.webp`));
    expect(r.images.map((i: any) => i.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(SIGNED_URL_TTL_SECONDS).toBe(900);
    expect(r.expiresAt).toBe("2026-01-01T00:15:00.000Z");
  });
  it("partial, missing individual, zero", async () => {
    expect((await run(["scene-1.webp", "scene-4.webp"])).r.images.map((i: any) => i.position)).toEqual([1, 4]);
    const z = await run([]);
    expect(z.r.status).toBe("ok"); expect(z.r.images).toEqual([]); expect(z.m.deps.signed).toEqual([]);
  });
  it("unexpected names never signed; only the authorized prefix", async () => {
    const { m } = await run(["scene-1.webp", "scene-7.webp", "scene-1.png", "x/scene-2.webp", "../scene-3.webp", "scene-01.webp", ".emptyFolderPlaceholder"]);
    expect(m.deps.signed).toEqual([[`${OWNER}/${STORY}/scene-1.webp`]]);
    expect(JSON.stringify(m.deps.signed)).not.toContain(OTHER_STORY);
  });
  it("storage failures are errors, never an empty success", async () => {
    const a = make(); await a.init(); a.deps.listFolder = async () => ({ data: null, error: { message: "x" } });
    expect(await getSharedStoryForToken(a.deps, a.token)).toEqual({ status: "error" });
    const b = make(); await b.init(); b.deps.signUrls = async () => ({ data: null, error: { message: "x" } });
    expect(await getSharedStoryForToken(b.deps, b.token)).toEqual({ status: "error" });
    const c = make(); await c.init(); c.deps.signUrls = async (p) => ({ data: p.map((x, i) => ({ path: x, signedUrl: i ? "u" : null, error: i ? null : "Not found" })), error: null });
    expect(await getSharedStoryForToken(c.deps, c.token)).toEqual({ status: "error" });
  });
});

describe("final recheck", () => {
  const seq = (...answers: Awaited<ReturnType<RecipientDeps["resolve"]>>[]) => { let i = 0; return async () => answers[Math.min(i++, answers.length - 1)]!; };
  const ok = { data: [{ story_id: STORY, owner_id: OWNER }], error: null };
  it.each([
    ["revoked between checks", { data: [], error: null }, "unavailable"],
    ["deletion marker between checks", { data: [], error: null }, "unavailable"],
    ["different identity", { data: [{ story_id: OTHER_STORY, owner_id: OWNER }], error: null }, "unavailable"],
    ["unexpected failure", { data: null, error: { code: "57014" } }, "error"],
  ] as const)("%s → %s with no content or URLs", async (_n, second, expected) => {
    const m = make({ resolve: seq(ok, second as never) });
    const r = await getSharedStoryForToken(m.deps, m.token);
    expect(r).toEqual({ status: expected });
    expect(m.deps.signed.length).toBe(1); // URLs were prepared, then discarded
    expect(JSON.stringify(r)).not.toContain("signed");
  });
});
