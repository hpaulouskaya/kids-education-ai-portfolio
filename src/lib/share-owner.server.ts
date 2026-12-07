// Owner sharing operations. Dependencies are injected so the logic is testable without a network.
// Never logs tokens, links, hashes or ciphertext.
import type { CreateShareResult, LinkProblem, RevokeShareResult, ShareStatusResult } from "./share-schema";
import {
  ShareKeyError, decryptShareToken, encryptShareToken, generateShareToken, hashShareToken, importShareKey,
} from "./share-token.server";

type RpcResult = { data: unknown; error: { code?: string } | null };
export interface ShareDeps {
  rpc: (fn: "share_status" | "share_create" | "share_revoke", args: Record<string, unknown>) => Promise<RpcResult>;
  keyHex: string | undefined;
  origin: string | null; // trusted origin or null
}

const UNAVAILABLE = new Set(["not_found", "incomplete", "deleted"]);
const logErr = (op: string, e: unknown) => console.error(`[share] ${op} failed`, (e as { code?: string })?.code ?? "unknown");

export function shareUrl(origin: string | null, token: string): string | null {
  return origin ? `${origin}/s/${token}` : null;
}

async function linkFrom(deps: ShareDeps, storyId: string, cipher: unknown): Promise<{ url: string | null; linkProblem: LinkProblem | null }> {
  let key: CryptoKey;
  try { key = await importShareKey(deps.keyHex); } catch { return { url: null, linkProblem: "key_unavailable" }; }
  if (typeof cipher !== "string") return { url: null, linkProblem: "cannot_decrypt" };
  let token: string;
  try { token = await decryptShareToken(cipher, storyId, key); } catch { return { url: null, linkProblem: "cannot_decrypt" }; }
  const url = shareUrl(deps.origin, token);
  return { url, linkProblem: url ? null : "origin_unavailable" };
}

function firstRow(data: unknown): Record<string, unknown> | null {
  return Array.isArray(data) && data[0] && typeof data[0] === "object" ? (data[0] as Record<string, unknown>) : null;
}

export async function ownerShareStatus(deps: ShareDeps, owner: string, storyId: string): Promise<ShareStatusResult> {
  const r = await deps.rpc("share_status", { _owner: owner, _story: storyId });
  if (r.error) { logErr("status", r.error); return { status: "error" }; }
  const row = firstRow(r.data);
  const s = row?.["status"];
  if (s === "not_shared") return { status: "not_shared" };
  if (typeof s === "string" && UNAVAILABLE.has(s)) return { status: "unavailable" };
  if (s === "shared") return { status: "shared", ...(await linkFrom(deps, storyId, row?.["token_ciphertext"])) };
  logErr("status", { code: "unexpected_shape" });
  return { status: "error" };
}

export async function ownerCreateShare(deps: ShareDeps, owner: string, storyId: string): Promise<CreateShareResult> {
  let key: CryptoKey;
  try { key = await importShareKey(deps.keyHex); } catch (e) {
    if (e instanceof ShareKeyError) { console.error(`[share] key ${e.problem}`); return { status: "not_configured" }; }
    throw e;
  }
  const token = generateShareToken();
  const hash = await hashShareToken(token);
  const cipher = await encryptShareToken(token, storyId, key);
  const r = await deps.rpc("share_create", { _owner: owner, _story: storyId, _hash: hash, _cipher: cipher });
  if (r.error) { logErr("create", r.error); return { status: "error" }; }
  const row = firstRow(r.data);
  const s = row?.["status"];
  if (typeof s === "string" && UNAVAILABLE.has(s)) return { status: "unavailable" };
  // Only hand back our new token when the database confirms it persisted exactly our ciphertext.
  if (s === "created" && row?.["token_ciphertext"] === cipher) {
    const url = shareUrl(deps.origin, token);
    return { status: "created", url, linkProblem: url ? null : "origin_unavailable" };
  }
  if (s === "existing" || s === "created") return { status: "existing", ...(await linkFrom(deps, storyId, row?.["token_ciphertext"])) };
  logErr("create", { code: "unexpected_shape" });
  return { status: "error" };
}

export async function ownerRevokeShare(deps: Pick<ShareDeps, "rpc">, owner: string, storyId: string): Promise<RevokeShareResult> {
  const r = await deps.rpc("share_revoke", { _owner: owner, _story: storyId });
  if (r.error) { logErr("revoke", r.error); return { status: "error" }; }
  if (r.data === "revoked" || r.data === "not_shared") return { status: r.data };
  if (typeof r.data === "string" && UNAVAILABLE.has(r.data)) return { status: "unavailable" };
  logErr("revoke", { code: "unexpected_shape" });
  return { status: "error" };
}
