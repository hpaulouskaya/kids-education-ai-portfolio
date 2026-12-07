import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";

const m = vi.hoisted(() => ({ session: null as unknown, gen: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: m.session } }) } } }));
vi.mock("@/lib/story.functions", () => ({ generateStory: m.gen }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));

import { aiAccessMessage, isAuthRejection } from "@/lib/ai-access";
import { useGenerateStory } from "@/lib/use-generate-story";
import { storyStore } from "@/lib/story-store";
import { AiAccessNotice } from "@/components/AiAccessNotice";

const input = { age: 6, language: "ru" as const, situation: "Делиться", goal: "", storyType: "social" as const };

beforeEach(() => { sessionStorage.clear(); vi.clearAllMocks(); m.session = { access_token: "t" }; });

describe("messages", () => {
  it("EN and RU copy per kind and code", () => {
    expect(aiAccessMessage("story", "auth_required", "en")).toBe("Sign in or create an account to continue. Your answers will be saved.");
    expect(aiAccessMessage("story", "limit_reached", "ru")).toBe("На сегодня лимит новых историй исчерпан. Попробуйте завтра.");
    expect(aiAccessMessage("illustration", "limit_reached", "en")).toBe("You've reached today's limit for new pictures. Please try again tomorrow.");
    expect(aiAccessMessage("illustration", "unavailable", "ru")).toBe("Создание картинок временно недоступно. Попробуйте позже.");
    expect(aiAccessMessage("story", "unavailable", undefined)).toBe("Story creation is temporarily unavailable. Please try again later.");
  });
  it("recognises the auth middleware rejection only", () => {
    expect(isAuthRejection(new Error("Unauthorized: No authorization header provided"))).toBe(true);
    expect(isAuthRejection(new Error("Failed to fetch"))).toBe(false);
  });
});

describe("useGenerateStory", () => {
  it("signed out: saves inputs, never calls the server, asks to sign in", async () => {
    m.session = null;
    storyStore.setDraft({ title: "Old" } as never);
    const { result } = renderHook(() => useGenerateStory());
    let ok = true;
    await act(async () => { ok = await result.current.run(input); });
    expect(ok).toBe(false);
    expect(m.gen).not.toHaveBeenCalled();
    expect(storyStore.getInputs()).toMatchObject({ situation: "Делиться" });
    expect(storyStore.getDraft()).toMatchObject({ title: "Old" });
    expect(result.current.code).toBe("auth_required");
    expect(result.current.error).toBe("Войдите или создайте аккаунт, чтобы продолжить. Ваши ответы сохранятся.");
  });
  it("middleware rejection (expired session) maps to sign-in and keeps the draft", async () => {
    m.gen.mockRejectedValue(new Error("Unauthorized: Invalid token"));
    storyStore.setDraft({ title: "Old" } as never);
    const { result } = renderHook(() => useGenerateStory());
    await act(async () => { await result.current.run(input); });
    expect(result.current.code).toBe("auth_required");
    expect(storyStore.getDraft()).toMatchObject({ title: "Old" });
  });
  it("Regenerate on Review says the story and pictures are kept", async () => {
    m.session = null;
    const { result } = renderHook(() => useGenerateStory("review"));
    await act(async () => { await result.current.run({ ...input, language: "en" }); });
    expect(result.current.error).toBe("Sign in or create an account to continue. Your story and pictures will be kept.");
    expect(m.gen).not.toHaveBeenCalled();
  });
  it.each(["limit_reached", "unavailable"] as const)("%s shows the localized message and keeps the draft", async (code) => {
    m.gen.mockResolvedValue({ ok: false, error: "x", code });
    storyStore.setDraft({ title: "Old" } as never);
    const { result } = renderHook(() => useGenerateStory());
    await act(async () => { await result.current.run({ ...input, language: "en" }); });
    expect(result.current.error).toBe(aiAccessMessage("story", code, "en"));
    expect(storyStore.getDraft()).toMatchObject({ title: "Old" });
  });
});

describe("AiAccessNotice", () => {
  async function show(code: "auth_required" | "limit_reached", lang: string) {
    const root = createRootRoute({ component: () => <AiAccessNotice message="msg" code={code} lang={lang} redirect="/review" /> });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
    render(<RouterProvider router={router} />);
    await screen.findByText("msg");
  }
  it("sign-in prompt is an informational note, not an error, and returns to the given route", async () => {
    await show("auth_required", "ru");
    expect(screen.getByRole("status").textContent).toContain("msg");
    expect(screen.queryByRole("alert")).toBeNull();
    const link = screen.getByRole("link", { name: "Войти / Зарегистрироваться" });
    expect(link.getAttribute("href")).toBe("/auth?redirect=%2Freview");
    fireEvent.click(link);
  });
  it("no sign-in link for limit messages", async () => {
    await show("limit_reached", "en");
    expect(screen.getByRole("alert").textContent).toContain("msg");
    expect(screen.queryByRole("link")).toBeNull();
  });
});

import { SceneIllustrationPreview } from "@/components/SceneIllustrationPreview";
import * as illStore from "@/lib/illustration-store";

describe("picture card", () => {
  const story = { title: "T", childAge: 6, language: "ru", discussionQuestions: [], scenes: [{ id: 1, text: "s", illustration: { emoji: "🙂", caption: "c", tone: 1 } }] } as never;
  async function mount(gen: ReturnType<typeof vi.fn>) {
    const root = createRootRoute({ component: () => <SceneIllustrationPreview story={story} draftId="d1" generate={gen as never} sceneIndex={0} /> });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/review"] }) });
    render(<RouterProvider router={router} />);
    return screen.findByRole("button", { name: /Preview scene 1 illustration/ });
  }
  it("signed out: no generation request, RU sign-in prompt back to Review", async () => {
    m.session = null;
    vi.spyOn(illStore, "loadIllustration").mockResolvedValue(null as never);
    const gen = vi.fn();
    fireEvent.click(await mount(gen));
    expect(await screen.findByText("Войдите или создайте аккаунт, чтобы продолжить. Ваша история и картинки сохранятся.")).toBeTruthy();
    expect(gen).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Войти / Зарегистрироваться" }).getAttribute("href")).toBe("/auth?redirect=%2Freview");
  });
  it("limit reached: localized message, no picture saved", async () => {
    vi.spyOn(illStore, "loadIllustration").mockResolvedValue(null as never);
    const save = vi.spyOn(illStore, "saveIllustration");
    const gen = vi.fn().mockResolvedValue({ ok: false, error: "x", code: "limit_reached" });
    fireEvent.click(await mount(gen));
    expect(await screen.findByText("На сегодня лимит новых картинок исчерпан. Попробуйте завтра.")).toBeTruthy();
    expect(gen).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });
});
