// Temporary per-tab store (sessionStorage). No database by design.
// Format 2: all content has an owner ("anon" or an account id). Content without the format marker or
// without an owner is ambiguous legacy data and is dropped before anything can read it.
import type { Story } from "@/data/mockStory";
import type { StoryInput } from "./story-schema";

export const ANON = "anon";
export type DraftSource = "ai" | "example";
export type Discarded = { draftId: string | null; owner: string | null };

const K = {
  v: "kea.v", owner: "kea.owner", source: "kea.source",
  inputs: "kea.inputs", draft: "kea.draft", approved: "kea.approved", draftId: "kea.draftId",
} as const;
const CONTENT = [K.inputs, K.draft, K.approved, K.draftId, K.owner, K.source];

// Lifecycle counter (memory only): bumped whenever the workspace is discarded or the signed-in identity changes.
let epoch = 0;
const subs = new Set<() => void>();
let discardHook: ((d: Discarded) => void) | null = null;
function bump() { epoch++; for (const f of [...subs]) f(); }

/** False on the server or when storage is blocked. Drops legacy content on first touch. */
function ready(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const s = sessionStorage;
    if (s.getItem(K.v) !== "2") { for (const k of CONTENT) s.removeItem(k); s.setItem(K.v, "2"); }
    else if (s.getItem(K.owner) == null && (s.getItem(K.inputs) != null || s.getItem(K.draft) != null)) for (const k of CONTENT) s.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

function read<T>(key: string): T | null {
  if (!ready()) return null;
  try {
    const v = sessionStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, v: unknown) {
  if (!ready()) return;
  if (v == null) sessionStorage.removeItem(key);
  else sessionStorage.setItem(key, JSON.stringify(v));
}

function newDraftId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Removes every content key at once; access is revoked before any picture cleanup starts. */
function discard(): Discarded | null {
  if (!ready()) return null;
  const d: Discarded = { draftId: read<string>(K.draftId), owner: read<string>(K.owner) };
  const had = CONTENT.some((k) => sessionStorage.getItem(k) != null);
  for (const k of CONTENT) sessionStorage.removeItem(k);
  bump();
  if (!had) return null;
  discardHook?.(d);
  return d;
}

/** New content under `owner`: same owner keeps the workspace, an account may take over anonymous content, anything else replaces it. */
function adopt(owner: string) {
  const cur = read<string>(K.owner);
  if (cur === owner) return;
  if (cur != null && !(cur === ANON && owner !== ANON)) discard();
  write(K.owner, owner);
}

export const storyStore = {
  getOwner: () => read<string>(K.owner),
  getSource: (): DraftSource => (read<string>(K.source) === "example" ? "example" : "ai"),
  getInputs: () => read<StoryInput>(K.inputs),
  /** `owner` is the account id, or ANON only for content made while signed out. */
  setInputs: (v: StoryInput, owner: string = ANON) => { adopt(owner); write(K.inputs, v); },
  getDraft: () => read<Story>(K.draft),
  setDraft: (v: Story, owner: string = ANON, source: DraftSource = "ai") => {
    adopt(owner);
    write(K.draft, v);
    write(K.draftId, newDraftId()); // new draft => new ID (illustrations are keyed by it; older operations no longer match)
    write(K.approved, null); // new draft always needs fresh approval
    write(K.source, source);
  },
  /** Stable per draft; survives refresh. */
  getDraftId: (): string | null => {
    if (!read<Story>(K.draft)) return null;
    let id = read<string>(K.draftId);
    if (!id) write(K.draftId, (id = newDraftId()));
    return id;
  },
  /** The stored id as-is, without creating one. */
  rawDraftId: () => read<string>(K.draftId),
  getApproved: () => read<Story>(K.approved),
  approveDraft: () => write(K.approved, read<Story>(K.draft)),
  /** Clears this tab's story only when it is exactly the given draft id. */
  clearIfDraft: (id: string): boolean => {
    if (read<string>(K.draftId) !== id) return false;
    write(K.draft, null); write(K.approved, null); write(K.draftId, null); write(K.source, null);
    return true;
  },
  /** Anonymous content becomes this account's. Returns the draft id whose pictures should follow. */
  claim: (owner: string): string | null => {
    if (read<string>(K.owner) !== ANON) return null;
    write(K.owner, owner);
    return read<string>(K.draftId);
  },
  discard,
  setDiscardHook: (f: (d: Discarded) => void) => { discardHook = f; },
  epoch: () => epoch,
  bump,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};
