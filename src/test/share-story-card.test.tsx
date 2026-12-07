import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareStoryCardController, type ShareActions } from "@/components/ShareStoryCard";
import type { CreateShareResult, ShareStatusResult } from "@/lib/share-schema";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const LINK_A = "https://app.test/s/fake-link-a";
const LINK_B = "https://app.test/s/fake-link-b";
const shared = (url: string | null = LINK_A, linkProblem: "key_unavailable" | "cannot_decrypt" | "origin_unavailable" | null = null): ShareStatusResult => ({ status: "shared", url, linkProblem });

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}

let props = { userId: "parent-a", storyId: ID_A, language: "en" as "en" | "ru" };
let actions: { [K in keyof ShareActions]: ReturnType<typeof vi.fn<ShareActions[K]>> };
const subscribers = new Set<() => void>();
function Host() {
  const value = useSyncExternalStore((fn) => { subscribers.add(fn); return () => subscribers.delete(fn); }, () => props);
  return <ShareStoryCardController {...value} actions={actions} />;
}
async function mount(value = props, strict = false) {
  props = value;
  const router = createRouter({ routeTree: createRootRoute({ component: Host }), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  const app = <RouterProvider router={router} />;
  return render(strict ? <StrictMode>{app}</StrictMode> : app);
}
async function change(next: Partial<typeof props>) {
  props = { ...props, ...next };
  await act(async () => { subscribers.forEach((fn) => fn()); });
}
function setClipboard(writeText?: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: writeText ? { writeText } : undefined });
}

beforeEach(() => {
  vi.clearAllMocks();
  props = { userId: "parent-a", storyId: ID_A, language: "en" };
  actions = { status: vi.fn(), create: vi.fn(), revoke: vi.fn() };
  actions.status.mockResolvedValue({ status: "not_shared" });
  setClipboard(vi.fn().mockResolvedValue(undefined));
  localStorage.clear();
  sessionStorage.clear();
});

describe("owner story sharing", () => {
  it("loads status before showing the unshared state", async () => {
    const d = deferred<ShareStatusResult>();
    actions.status.mockReturnValue(d.promise);
    await mount();
    expect(screen.getByRole("status").textContent).toContain("Checking sharing");
    expect(screen.queryByRole("button", { name: "Share story" })).toBeNull();
    await act(async () => d.resolve({ status: "not_shared" }));
    expect(await screen.findByText("Share this story")).toBeTruthy();
    expect(screen.getByText("Share this story with another parent using a private link.")).toBeTruthy();
    expect(actions.status).toHaveBeenCalledWith(ID_A);
  });

  it("shows an existing active share without exposing its URL by default", async () => {
    actions.status.mockResolvedValue(shared());
    await mount();
    expect(await screen.findByText("Sharing is on")).toBeTruthy();
    expect(screen.getByText("Anyone with this link can read this story. You can stop sharing at any time.")).toBeTruthy();
    expect(screen.queryByDisplayValue(LINK_A)).toBeNull();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop sharing" })).toBeTruthy();
  });

  it("creates a share once despite duplicate clicks and then offers its link", async () => {
    const d = deferred<CreateShareResult>();
    actions.create.mockReturnValue(d.promise);
    await mount();
    const button = await screen.findByRole("button", { name: "Share story" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(actions.create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Turning on sharing…" })).toBeDisabled();
    await act(async () => d.resolve({ status: "created", url: LINK_A, linkProblem: null }));
    expect(await screen.findByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(actions.create).toHaveBeenCalledWith(ID_A);
  });

  it("accepts an existing result without creating another active link", async () => {
    actions.create.mockResolvedValue({ status: "existing", url: LINK_A, linkProblem: null });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    expect(await screen.findByText("Sharing is on")).toBeTruthy();
    expect(actions.create).toHaveBeenCalledTimes(1);
  });

  it("reports copied only after the clipboard write succeeds", async () => {
    const write = deferred<void>();
    const writeText = vi.fn().mockReturnValue(write.promise);
    setClipboard(writeText);
    actions.status.mockResolvedValue(shared());
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(screen.queryByText("Link copied")).toBeNull();
    await act(async () => write.resolve());
    expect(await screen.findByText("Link copied")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(LINK_A);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("offers manual copy only after clipboard failure", async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    actions.status.mockResolvedValue(shared());
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByText("Copy the link manually.")).toBeTruthy();
    expect(screen.getByDisplayValue(LINK_A)).toHaveProperty("readOnly", true);
    expect(screen.queryByText("Link copied")).toBeNull();
  });

  it("offers manual copy when the clipboard API is absent", async () => {
    setClipboard();
    actions.status.mockResolvedValue(shared());
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByDisplayValue(LINK_A)).toBeTruthy();
  });

  it("requires confirmation and cancellation never revokes", async () => {
    actions.status.mockResolvedValue(shared());
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    expect(screen.getByText("Stop sharing this story?")).toBeTruthy();
    expect(screen.getByText("Previously downloaded content or already-issued picture links may remain accessible.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(actions.revoke).not.toHaveBeenCalled();
    expect(screen.queryByText("Stop sharing this story?")).toBeNull();
    expect(screen.getByText("Sharing is on")).toBeTruthy();
  });

  it("revokes once despite duplicate clicks, clears the link, and preserves reader controls", async () => {
    const d = deferred<Awaited<ReturnType<ShareActions["revoke"]>>>();
    actions.status.mockResolvedValue(shared());
    actions.revoke.mockReturnValue(d.promise);
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    const confirm = screen.getByRole("button", { name: "Stop sharing" });
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole("button", { name: "Stopping sharing…" }));
    expect(actions.revoke).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve({ status: "revoked" }));
    expect(await screen.findByRole("button", { name: "Share story" })).toBeTruthy();
    expect(screen.queryByDisplayValue(LINK_A)).toBeNull();
    expect(screen.queryByText("Stop sharing this story?")).toBeNull();
  });

  it("treats an already absent share as safely revoked", async () => {
    actions.status.mockResolvedValue(shared());
    actions.revoke.mockResolvedValue({ status: "not_shared" });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(await screen.findByText("Share this story")).toBeTruthy();
  });

  it("sharing again uses the new link returned by the backend", async () => {
    actions.status.mockResolvedValueOnce(shared(LINK_A)).mockResolvedValue({ status: "not_shared" });
    actions.revoke.mockResolvedValue({ status: "revoked" });
    actions.create.mockResolvedValue({ status: "created", url: LINK_B, linkProblem: null });
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK_B));
    expect(writeText).not.toHaveBeenCalledWith(LINK_A);
  });

  it("retries a temporary status failure", async () => {
    actions.status.mockResolvedValueOnce({ status: "error" }).mockResolvedValueOnce({ status: "not_shared" });
    await mount();
    expect(await screen.findByText("We couldn’t check sharing. Please try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Share this story")).toBeTruthy();
  });

  it("handles creation failure and configuration failure without claiming success", async () => {
    actions.create.mockResolvedValueOnce({ status: "error" });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    expect(await screen.findByText("We couldn’t turn on sharing. Please try again.")).toBeTruthy();
    expect(screen.queryByText("Sharing is on")).toBeNull();
    actions.create.mockResolvedValueOnce({ status: "not_configured" });
    fireEvent.click(screen.getByRole("button", { name: "Share story" }));
    expect(await screen.findByText(/Sharing isn’t configured right now/)).toBeTruthy();
    expect(screen.queryByText("Sharing is on")).toBeNull();
  });

  it("keeps a shared link visible after a revocation failure", async () => {
    actions.status.mockResolvedValue(shared());
    actions.revoke.mockResolvedValue({ status: "error" });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(await screen.findAllByText(/We couldn’t stop sharing/)).not.toHaveLength(0);
    expect(screen.getByText("Sharing is on")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });

  it("refreshes authoritative status after an uncertain create result", async () => {
    actions.create.mockRejectedValue(new Error("network"));
    actions.status.mockResolvedValueOnce({ status: "not_shared" }).mockResolvedValueOnce(shared());
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    expect(await screen.findByText("Sharing is on")).toBeTruthy();
    expect(actions.status).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/couldn’t confirm/i)).toBeNull();
  });

  it("does not claim revocation after an uncertain result when status still says shared", async () => {
    actions.status.mockResolvedValue(shared());
    actions.revoke.mockRejectedValue(new Error("network"));
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
    expect(await screen.findAllByText(/We couldn’t confirm that sharing stopped/)).not.toHaveLength(0);
    expect(screen.getByText("Sharing is on")).toBeTruthy();
  });

  it("distinguishes an undecryptable link from an unavailable origin", async () => {
    actions.status.mockResolvedValue(shared(null, "cannot_decrypt"));
    await mount();
    expect(await screen.findByText("We couldn’t retrieve the link. You can stop sharing and create a new link.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
  });

  it("shows origin guidance without telling the owner to replace a valid share", async () => {
    actions.status.mockResolvedValue(shared(null, "origin_unavailable"));
    await mount();
    expect(await screen.findByText(/link can’t be made from this web address/)).toBeTruthy();
    expect(screen.queryByText(/stop sharing and create a new link/)).toBeNull();
    expect(screen.getByRole("button", { name: "Stop sharing" })).toBeTruthy();
  });

  it("handles authentication expiry without exposing internals", async () => {
    actions.status.mockRejectedValue(new Response(null, { status: 401 }));
    await mount();
    expect(await screen.findByText(/Your session may have expired/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain(`/story/${ID_A}`);
    expect(screen.queryByText(/401|Unauthorized/)).toBeNull();
  });

  it("offers sign-in recovery when creation fails because the session expired", async () => {
    actions.create.mockRejectedValue(new Response(null, { status: 401 }));
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    expect(await screen.findByText(/Your session may have expired/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share story" })).toBeDisabled();
  });

  it("clears the old link and ignores stale status after account and story changes", async () => {
    const first = deferred<ShareStatusResult>();
    const second = deferred<ShareStatusResult>();
    actions.status.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await mount();
    await change({ userId: "parent-b", storyId: ID_B });
    expect(screen.queryByDisplayValue(LINK_A)).toBeNull();
    await act(async () => second.resolve(shared(LINK_B)));
    expect(await screen.findByText("Sharing is on")).toBeTruthy();
    await act(async () => first.resolve(shared(LINK_A)));
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK_B));
    expect(writeText).not.toHaveBeenCalledWith(LINK_A);
  });

  it("ignores a stale create response from the previous story", async () => {
    const creating = deferred<CreateShareResult>();
    actions.create.mockReturnValue(creating.promise);
    actions.status.mockResolvedValueOnce({ status: "not_shared" }).mockResolvedValueOnce(shared(LINK_B));
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    await change({ storyId: ID_B });
    expect(await screen.findByText("Sharing is on")).toBeTruthy();
    await act(async () => creating.resolve({ status: "created", url: LINK_A, linkProblem: null }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK_B));
    expect(writeText).not.toHaveBeenCalledWith(LINK_A);
  });

  it("ignores a late clipboard result after the story changes", async () => {
    const writing = deferred<void>();
    const writeText = vi.fn().mockReturnValue(writing.promise);
    setClipboard(writeText);
    actions.status.mockResolvedValueOnce(shared(LINK_A)).mockResolvedValueOnce({ status: "not_shared" });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    await change({ storyId: ID_B });
    await act(async () => writing.resolve());
    expect(screen.queryByText("Link copied")).toBeNull();
    expect(screen.queryByDisplayValue(LINK_A)).toBeNull();
    expect(await screen.findByText("Share this story")).toBeTruthy();
  });

  it("hides all sharing controls for pending-deletion or unavailable stories", async () => {
    actions.status.mockResolvedValue({ status: "unavailable" });
    await mount();
    await waitFor(() => expect(actions.status).toHaveBeenCalled());
    expect(screen.queryByText(/Share this story|Sharing is on/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("hides controls if deletion is discovered during creation", async () => {
    actions.create.mockResolvedValue({ status: "unavailable" });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Share story" }));
    await waitFor(() => expect(screen.queryByText("Share this story")).toBeNull());
    expect(screen.queryByText("Sharing is on")).toBeNull();
  });

  it("uses the approved Russian sharing and revocation copy", async () => {
    actions.status.mockResolvedValue(shared());
    await mount({ userId: "parent-a", storyId: ID_A, language: "ru" });
    expect(await screen.findByText("Доступ по ссылке открыт")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Копировать ссылку" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть доступ" }));
    expect(screen.getByText("Закрыть доступ к истории?")).toBeTruthy();
    expect(screen.getByText("Ранее загруженный контент и уже выданные ссылки на иллюстрации могут оставаться доступными.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Отмена" })).toBeTruthy();
  });

  it("uses Russian unshared copy", async () => {
    await mount({ userId: "parent-a", storyId: ID_A, language: "ru" });
    expect(await screen.findByText("Поделиться историей")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Поделиться" })).toBeTruthy();
  });
});
