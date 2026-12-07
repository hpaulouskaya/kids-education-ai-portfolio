// Local Reader cloud state: deletion-status check, autosave and confirmed-deletion cleanup.
// Owned by the Reader gate so a confirmed deletion hides all story content, not just the save card.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Story } from "@/data/mockStory";
import { clearLocalCopyStrict } from "./cloud-delete";
import { getCloudStatus, saveApprovedStory } from "./cloud-save";
import { currentAccount, takeTicket, ticketValid } from "./local-lifecycle";
import { storyStore } from "./story-store";

export type LocalPhase = "idle" | "checking" | "rechecking" | "saving" | "saved" | "failed";
export type Removed = { kind: "deleted" | "deletion_pending"; cleanup: "pending" | "done" | "failed" };
const isRemoved = (s: string): s is Removed["kind"] => s === "deleted" || s === "deletion_pending";

export function useLocalCloudState(story: Story | null, userId: string | null, draftId: string | null) {
  const [phase, setPhase] = useState<LocalPhase>("idle");
  const [removed, setRemoved] = useState<Removed | null>(null); // latched: never un-removed
  const gen = useRef(0);
  const storyRef = useRef(story);
  storyRef.current = story;
  const removedRef = useRef(false);

  const run = useCallback(async (uid: string, id: string, initial: boolean) => {
    const my = ++gen.current;
    const live = () => my === gen.current && !removedRef.current;
    const confirm = async (kind: Removed["kind"]) => {
      if (!live()) return; // stale responses never update state or clear data
      removedRef.current = true;
      setRemoved({ kind, cleanup: "pending" });
      const ok = await clearLocalCopyStrict(id); // matching id only
      setRemoved({ kind, cleanup: ok ? "done" : "failed" });
    };
    setPhase(initial ? "checking" : "rechecking");
    // Identity, workspace owner and draft are fixed here and re-checked before every later request.
    const account = await currentAccount();
    const ticket = takeTicket(account);
    if (account.id !== uid || ticket.owner !== uid || ticket.draftId !== id) return; // not this account's story: no cloud call at all
    const ok = async () => live() && (await ticketValid(ticket));
    if (!(await ok())) return;
    let s;
    try { s = await getCloudStatus(id); } catch { if (await ok()) setPhase("failed"); return; }
    if (!(await ok())) return;
    if (isRemoved(s)) return confirm(s);
    if (s === "saved") return setPhase("saved");
    const st = storyRef.current;
    if (!st) return setPhase("failed");
    setPhase("saving");
    const res = await saveApprovedStory({ story: st, storyId: id, userId: uid, storyType: storyStore.getInputs()?.storyType ?? "social" }, { guard: ok });
    if (!(await ok())) return; // stopped or superseded: no state update, no further request
    if (res.ok) return setPhase("saved");
    // A save failure counts as deletion only when a fresh lookup confirms the marker.
    try {
      const again = await getCloudStatus(id);
      if (!(await ok())) return;
      if (isRemoved(again)) return confirm(again);
      if (again === "saved") return setPhase("saved");
    } catch { /* unverified: stay "failed" */ }
    if (await ok()) setPhase("failed");
  }, []);

  useEffect(() => {
    if (removedRef.current) return;
    // The built-in example is never checked against or saved to the cloud.
    if (!userId || !draftId || !story || storyStore.getSource() === "example") { gen.current++; setPhase("idle"); return; }
    void run(userId, draftId, true);
    return () => { gen.current++; };
  }, [userId, draftId, story, run]);

  const retry = useCallback(() => { if (userId && draftId && !removedRef.current && storyStore.getSource() !== "example") void run(userId, draftId, false); }, [userId, draftId, run]);
  return { phase, removed, retry };
}
