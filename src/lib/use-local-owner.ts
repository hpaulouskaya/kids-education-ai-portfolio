// Guard for screens that show browser-kept answers, drafts or pictures.
// Nothing is read before the session is known; content is shown only to its owner.
import { useEffect, useState, useSyncExternalStore } from "react";
import { accessFor, claimWorkspace, invalidateWorkspace, observeIdentity, retryPendingCleanup } from "./local-lifecycle";
import { storyStore } from "./story-store";
import { useSession } from "./use-session";

export type LocalAccess = "loading" | "visible" | "hidden";

export function useLocalWorkspace(): { access: LocalAccess; identity: string | null | undefined; epoch: number } {
  const session = useSession();
  const identity = session === undefined ? undefined : (session?.user.id ?? null);
  const epoch = useSyncExternalStore(storyStore.subscribe, storyStore.epoch, () => 0);
  const [, rerender] = useState(0);
  // Storage is read only once the session is known, which never happens during server rendering.
  const need = identity === undefined ? "loading" : accessFor(identity);

  useEffect(() => {
    if (identity === undefined) return;
    observeIdentity(identity);
    if (need === "claim" && identity) { claimWorkspace(identity); rerender((n) => n + 1); }
    else if (need === "discard") void invalidateWorkspace(); // bumps the counter, which re-renders
    void retryPendingCleanup();
  }, [identity, need, epoch]);

  // A page restored from the browser's back-forward cache keeps old screen state: force a fresh read.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) storyStore.bump(); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  return { access: need === "visible" || need === "hidden" ? need : "loading", identity, epoch };
}
