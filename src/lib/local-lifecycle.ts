// Local workspace lifecycle: who the browser-kept answers, draft and pictures belong to, and when
// work started for one identity or draft must be thrown away. Access is revoked first (storage keys
// removed, counter bumped); physical picture removal is separate, best-effort and retried.
import { supabase } from "@/integrations/supabase/client";
import { getCloudStatus } from "./cloud-save";
import { claimDraftIllustrations, countDraftIllustrations, deleteDraftIllustrations, runCleanup } from "./illustration-store";
import { ANON, storyStore, type Discarded } from "./story-store";

export type Account = { signedIn: boolean; id: string | null };

/** Fresh read of the session the next request would be sent with. Failure counts as signed out. */
export async function currentAccount(): Promise<Account> {
  try {
    const { data } = await supabase.auth.getSession();
    const s = data.session as { user?: { id?: string } } | null;
    return { signedIn: !!s, id: s?.user?.id ?? null };
  } catch {
    return { signedIn: false, id: null };
  }
}

// ---- identity observation -------------------------------------------------------------------
let known: string | null | undefined;
/** Called by mounted screens with the session they see. Any change (also to or from signed out) invalidates running work. */
export function observeIdentity(id: string | null) {
  if (known !== undefined && known !== id) storyStore.bump();
  known = id;
}

// ---- tickets --------------------------------------------------------------------------------
export type Ticket = { epoch: number; signedIn: boolean; account: string | null; owner: string | null; draftId: string | null };

/** Snapshot at the start of an async operation: lifecycle counter, identity, workspace owner and draft. */
export function takeTicket(a: Account): Ticket {
  return { epoch: storyStore.epoch(), signedIn: a.signedIn, account: a.id, owner: storyStore.getOwner(), draftId: storyStore.rawDraftId() };
}

/** True only when nothing changed since the ticket: counter, owner, draft, and a fresh session read. */
export async function ticketValid(t: Ticket): Promise<boolean> {
  const same = () => storyStore.epoch() === t.epoch && storyStore.getOwner() === t.owner && storyStore.rawDraftId() === t.draftId;
  if (!same()) return false;
  const a = await currentAccount();
  return same() && a.signedIn === t.signedIn && a.id === t.account;
}

// ---- access ---------------------------------------------------------------------------------
export type AccessNeed = "visible" | "hidden" | "claim" | "discard";
/** What the current identity may do with this tab's content. Pure read. */
export function accessFor(identity: string | null): AccessNeed {
  const owner = storyStore.getOwner();
  if (owner == null) return "visible"; // nothing kept
  if (owner === ANON) return identity ? "claim" : "visible";
  if (owner === identity) return "visible";
  return identity ? "discard" : "hidden"; // signed out without an explicit sign-out: keep for the same parent
}

export function claimWorkspace(identity: string) {
  const draftId = storyStore.claim(identity);
  if (draftId) void claimDraftIllustrations(draftId, identity).catch(() => {});
}

// ---- cleanup --------------------------------------------------------------------------------
const QUEUE = "kea.cleanup"; // ids only; survives tab close so removal can be retried
type Job = { d: string; o: string };
function readQueue(): Job[] {
  try {
    const v = JSON.parse(localStorage.getItem(QUEUE) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((j): j is Job => !!j && typeof (j as Job).d === "string" && typeof (j as Job).o === "string") : [];
  } catch { return []; }
}
function writeQueue(q: Job[]) {
  try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q.slice(-50))); else localStorage.removeItem(QUEUE); } catch { /* blocked storage */ }
}

/** Removes the discarded draft's pictures for its owner only. False = still on the device (queued for retry). */
async function cleanupDiscarded(d: Discarded): Promise<boolean> {
  if (!d.draftId) return true;
  const job: Job = { d: d.draftId, o: d.owner ?? ANON };
  writeQueue([...readQueue().filter((j) => j.d !== job.d), job]);
  try {
    await deleteDraftIllustrations(job.d, job.o);
    writeQueue(readQueue().filter((j) => j.d !== job.d));
    return true;
  } catch { return false; }
}

let lastCleanup: Promise<boolean> = Promise.resolve(true);
storyStore.setDiscardHook((d) => { lastCleanup = cleanupDiscarded(d); });

/** Revokes access to this tab's answers, draft, approval and pictures now; resolves to whether the pictures were physically removed. */
export function invalidateWorkspace(): Promise<boolean> {
  lastCleanup = Promise.resolve(true);
  storyStore.discard();
  return lastCleanup;
}

let retried = false;
/** Once per page load: age/legacy sweep, then earlier removals that failed. */
export async function retryPendingCleanup(force = false) {
  if ((retried && !force) || typeof window === "undefined") return;
  retried = true;
  try { await runCleanup(); } catch { return; }
  for (const j of readQueue()) {
    if (j.d === storyStore.rawDraftId()) continue;
    try { await deleteDraftIllustrations(j.d, j.o); writeQueue(readQueue().filter((x) => x.d !== j.d)); } catch { /* keep for next time */ }
  }
}

// ---- built-in example -----------------------------------------------------------------------
/** True when opening the built-in example would replace a generated story that is not confirmed saved.
 *  Signed out there is nothing to look up, so no cloud request is made. Reads no story content. */
export async function exampleReplacesUnsaved(identity: string | null): Promise<boolean> {
  if (!storyStore.rawDraftId() || !storyStore.getDraft() || storyStore.getSource() === "example") return false;
  if (!identity || storyStore.getOwner() !== identity) return true;
  return (await unsavedWork()) !== null;
}

// ---- sign-out warning -----------------------------------------------------------------------
export type Unsaved = { known: boolean; lang: "en" | "ru" };
export const localLang = (): "en" | "ru" => ((storyStore.getDraft()?.language ?? storyStore.getInputs()?.language) === "ru" ? "ru" : "en");

/** Generated story or pictures in this tab that a cloud lookup has not confirmed saved. A failed lookup counts as unsaved. */
export async function unsavedWork(): Promise<Unsaved | null> {
  const draftId = storyStore.rawDraftId();
  if (!draftId || !storyStore.getDraft()) return null;
  let pictures = true;
  try { pictures = (await countDraftIllustrations(draftId, storyStore.getOwner() ?? ANON)) > 0; } catch { /* unknown: assume there are some */ }
  if (storyStore.getSource() === "example" && !pictures) return null;
  const lang = localLang();
  try {
    const s = await getCloudStatus(draftId);
    return s === "not_saved" || s === "incomplete" ? { known: true, lang } : null;
  } catch { return { known: false, lang }; }
}
