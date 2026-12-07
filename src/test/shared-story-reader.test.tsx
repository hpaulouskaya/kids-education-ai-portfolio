import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedStoryResult } from "@/lib/share-schema";

const m = vi.hoisted(() => ({ save: vi.fn(), gen: vi.fn(), ill: vi.fn() }));
vi.mock("@/lib/cloud-save", () => ({ saveApprovedStory: m.save, getCloudStatus: m.save }));
vi.mock("@/lib/story.functions", () => ({ generateStory: m.gen }));
vi.mock("@/lib/illustration.functions", () => ({ generateIllustration: m.ill, generateScenePlan: m.ill }));

import { MAX_AUTO_RENEWALS, SharedStoryGate, type FetchShared } from "@/components/SharedStoryReader";
import { redactSharePath } from "@/lib/lovable-error-reporting";

function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
const T1 = "a".repeat(43), T2 = "b".repeat(43);
const future = (ms = 900_000) => new Date(Date.now() + ms).toISOString();
function ok(o: { title?: string; lang?: "en" | "ru"; images?: number[]; v?: number; expiresAt?: string } = {}): SharedStoryResult {
  const title = o.title ?? "Shared tale";
  return {
    status: "ok",
    story: {
      title, language: o.lang ?? "en",
      scenes: [1, 2, 3, 4, 5, 6].map((p) => ({ position: p, text: `${title} text ${p}`, illustration: { emoji: "🌟", caption: `cap ${p}`, tone: 1 as const } })),
      discussionQuestions: [`${title} Q1?`, `${title} Q2?`],
    },
    images: (o.images ?? [1, 2, 3, 4, 5, 6]).map((p) => ({ position: p, url: `https://img.test/${p}?v=${o.v ?? 1}` })),
    expiresAt: o.expiresAt ?? future(),
  };
}

let el: { token: string } = { token: T1 };
let fetchShared: ReturnType<typeof vi.fn<FetchShared>>;
const subs = new Set<() => void>();
function Host() {
  const v = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => el);
  return <SharedStoryGate token={v.token} fetchShared={fetchShared} />;
}
async function mount(token = T1, strict = false) {
  el = { token };
  const router = createRouter({ routeTree: createRootRoute({ component: Host }), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  const app = <RouterProvider router={router} />;
  return render(strict ? <StrictMode>{app}</StrictMode> : app);
}
async function changeToken(token: string) { el = { token }; await act(async () => { subs.forEach((f) => f()); }); }
const next = () => fireEvent.click(screen.getByRole("button", { name: /^(Next|Questions)$/ }));
const imgs = () => Array.from(document.querySelectorAll("img"));

beforeEach(() => { vi.clearAllMocks(); fetchShared = vi.fn<FetchShared>(); sessionStorage.clear(); localStorage.clear(); });

describe("shared story reader", () => {
  it("loading, then all six scenes with pictures and the questions; English lang", async () => {
    const d = deferred<SharedStoryResult>(); fetchShared.mockReturnValue(d.promise);
    await mount();
    expect(screen.getByRole("status").textContent).toContain("Opening story");
    expect(screen.getByRole("status").textContent).toContain("Открываем историю…");
    await act(async () => d.resolve(ok()));
    for (let i = 1; i <= 6; i++) {
      expect(await screen.findByText(`Shared tale text ${i}`)).toBeTruthy();
      expect(screen.getByAltText(`cap ${i}`).getAttribute("src")).toBe(`https://img.test/${i}?v=1`);
      next();
    }
    expect(screen.getByText("Shared tale Q1?")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).getAttribute("lang")).toBe("en");
    expect(fetchShared).toHaveBeenCalledTimes(1);
    expect(fetchShared).toHaveBeenCalledWith(T1);
  });

  it("Russian story sets content lang ru", async () => {
    fetchShared.mockResolvedValue(ok({ title: "Тайна", lang: "ru" }));
    await mount();
    const h = await screen.findByRole("heading", { level: 1, name: "Тайна" });
    expect(h.getAttribute("lang")).toBe("ru");
    expect(screen.getByText("Тайна text 1").closest("section")?.getAttribute("lang")).toBe("ru");
  });

  it("zero and partial images fall back to emoji", async () => {
    fetchShared.mockResolvedValue(ok({ images: [2] }));
    await mount();
    await screen.findByText("Shared tale text 1");
    expect(imgs()).toHaveLength(0);
    expect(screen.getByRole("img", { name: /cap 1/ })).toBeTruthy();
    next();
    expect(screen.getByAltText("cap 2")).toBeTruthy();
    next();
    expect(imgs()).toHaveLength(0);
  });

  it("no owner/app controls: no links, no Create Another Story, no save/generate calls, no storage", async () => {
    fetchShared.mockResolvedValue(ok());
    await mount();
    await screen.findByText("Shared tale text 1");
    for (let i = 0; i < 6; i++) next();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByText(/Create Another Story|My Stories|New story|Sign in|Sign out/)).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Previous", "Next"]);
    expect(m.save).not.toHaveBeenCalled(); expect(m.gen).not.toHaveBeenCalled(); expect(m.ill).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0); expect(localStorage.length).toBe(0);
  });

  it("unavailable shows one generic message (EN + RU) and no content", async () => {
    fetchShared.mockResolvedValue({ status: "unavailable" });
    await mount();
    expect(await screen.findByText("This story is unavailable. The link may no longer be active.")).toBeTruthy();
    expect(screen.getByText("Эта история недоступна. Возможно, ссылка больше не активна.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("temporary error is not shown as revoked and retry recovers", async () => {
    fetchShared.mockResolvedValueOnce({ status: "error" }).mockRejectedValueOnce(new Error("net")).mockResolvedValueOnce(ok());
    await mount();
    expect(await screen.findByText("We couldn’t open the story. Please try again.")).toBeTruthy();
    expect(screen.getByText("Не удалось открыть историю. Попробуйте ещё раз.")).toBeTruthy();
    expect(screen.getByText("Попробовать снова")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(screen.queryByText(/unavailable/)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Shared tale text 1")).toBeTruthy();
    expect(fetchShared).toHaveBeenCalledTimes(3);
  });

  it("works under StrictMode with a single request", async () => {
    fetchShared.mockResolvedValue(ok());
    await mount(T1, true);
    expect(await screen.findByText("Shared tale text 1")).toBeTruthy();
    expect(fetchShared).toHaveBeenCalledTimes(1);
  });

  it("navigating to a scene with an expired URL renews and keeps the scene", async () => {
    fetchShared.mockResolvedValueOnce(ok({ expiresAt: future(10_000) })).mockResolvedValueOnce(ok({ v: 2 }));
    await mount();
    await screen.findByText("Shared tale text 1");
    // already inside the skew window: emoji shown, renewal requested
    await waitFor(() => expect(fetchShared).toHaveBeenCalledTimes(2));
    next(); next();
    expect(await screen.findByText("Shared tale text 3")).toBeTruthy();
    expect(screen.getByAltText("cap 3").getAttribute("src")).toBe("https://img.test/3?v=2");
  });

  it("concurrent image errors share one renewal; scene position preserved", async () => {
    fetchShared.mockResolvedValueOnce(ok());
    await mount();
    await screen.findByText("Shared tale text 1");
    next(); next(); next(); // scene 4
    const d = deferred<SharedStoryResult>(); fetchShared.mockReturnValueOnce(d.promise);
    fireEvent.error(screen.getByAltText("cap 4"));
    expect(fetchShared).toHaveBeenCalledTimes(2);
    // another failure while renewal is in flight (different scene key) still makes no new request
    next();
    fireEvent.error(screen.getByAltText("cap 5"));
    expect(fetchShared).toHaveBeenCalledTimes(2);
    await act(async () => d.resolve(ok({ v: 2 })));
    expect(screen.getByText("Shared tale text 5")).toBeTruthy();
    expect(screen.getByAltText("cap 5").getAttribute("src")).toBe("https://img.test/5?v=2");
  });

  it("renewal returning unavailable removes the story", async () => {
    fetchShared.mockResolvedValueOnce(ok()).mockResolvedValueOnce({ status: "unavailable" });
    await mount();
    await screen.findByText("Shared tale text 1");
    fireEvent.error(screen.getByAltText("cap 1"));
    expect(await screen.findByText(/This story is unavailable/)).toBeTruthy();
    expect(screen.queryByText(/Shared tale/)).toBeNull();
    expect(imgs()).toHaveLength(0);
  });

  it("renewal temporary error keeps the story and offers manual retry", async () => {
    fetchShared.mockResolvedValueOnce(ok()).mockResolvedValueOnce({ status: "error" }).mockResolvedValueOnce(ok({ v: 3 }));
    await mount();
    await screen.findByText("Shared tale text 1");
    fireEvent.error(screen.getByAltText("cap 1"));
    expect(await screen.findByText("Some pictures couldn’t load.")).toBeTruthy();
    expect(screen.getByText("Не удалось загрузить некоторые иллюстрации.")).toBeTruthy();
    expect(screen.getByText("Shared tale text 1")).toBeTruthy();
    expect(screen.queryByText(/unavailable/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByAltText("cap 1").getAttribute("src")).toBe("https://img.test/1?v=3"));
  });

  it("automatic renewals are bounded: once per scene per window, and a global cap; manual retry still works", async () => {
    fetchShared.mockResolvedValue(ok()); // every renewal returns same expiry window ... but new URLs keep failing
    let v = 1;
    const exp = future();
    fetchShared.mockImplementation(async () => ok({ v: v++, expiresAt: exp }));
    await mount();
    await screen.findByText("Shared tale text 1");
    fireEvent.error(screen.getByAltText("cap 1"));
    await waitFor(() => expect(fetchShared).toHaveBeenCalledTimes(2));
    fireEvent.error(screen.getByAltText("cap 1")); // same scene, same window: no more requests
    await act(async () => {});
    expect(fetchShared).toHaveBeenCalledTimes(2);
    // global cap with changing windows
    next();
    let t = Date.now() + 900_000;
    fetchShared.mockImplementation(async () => ok({ v: v++, expiresAt: new Date((t += 1000)).toISOString() }));
    for (let i = 0; i < MAX_AUTO_RENEWALS + 4; i++) {
      const img = document.querySelector("img");
      if (img) fireEvent.error(img);
      await act(async () => {});
    }
    expect(fetchShared).toHaveBeenCalledTimes(1 + MAX_AUTO_RENEWALS);
    expect(screen.getByText("Some pictures couldn’t load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetchShared).toHaveBeenCalledTimes(2 + MAX_AUTO_RENEWALS));
  });

  it("token change shows loading, never the previous story, and drops stale responses", async () => {
    const d1 = deferred<SharedStoryResult>(), d2 = deferred<SharedStoryResult>();
    fetchShared.mockResolvedValueOnce(ok({ title: "First" }));
    await mount(T1);
    await screen.findByText("First text 1");
    const renew = deferred<SharedStoryResult>();
    fetchShared.mockReturnValueOnce(renew.promise);
    fireEvent.error(screen.getByAltText("cap 1")); // in-flight renewal for T1
    fetchShared.mockReturnValueOnce(d2.promise);
    await changeToken(T2);
    expect(screen.queryByText(/First/)).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(fetchShared).toHaveBeenLastCalledWith(T2);
    await act(async () => renew.resolve(ok({ title: "Stale" })));
    expect(screen.queryByText(/Stale|First/)).toBeNull();
    await act(async () => d2.resolve(ok({ title: "Second" })));
    expect(await screen.findByText("Second text 1")).toBeTruthy();
    void d1;
  });

  it("ignores a response arriving after unmount", async () => {
    const d = deferred<SharedStoryResult>(); fetchShared.mockReturnValue(d.promise);
    const r = await mount();
    r.unmount();
    await act(async () => d.resolve(ok()));
    expect(screen.queryByText(/Shared tale/)).toBeNull();
  });

  it("back-forward cache restore re-checks the link", async () => {
    fetchShared.mockResolvedValueOnce(ok()).mockResolvedValueOnce({ status: "unavailable" });
    await mount();
    await screen.findByText("Shared tale text 1");
    await act(async () => { const e = new Event("pageshow") as PageTransitionEvent; Object.defineProperty(e, "persisted", { value: true }); window.dispatchEvent(e); });
    expect(await screen.findByText(/This story is unavailable/)).toBeTruthy();
  });

  it("error reporting never includes the share token", () => {
    expect(redactSharePath(`/s/${T1}`)).toBe("/s/[redacted]");
    expect(redactSharePath("/story/abc")).toBe("/story/abc");
  });
});
