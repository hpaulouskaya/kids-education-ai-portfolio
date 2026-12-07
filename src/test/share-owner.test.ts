// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { ownerCreateShare, ownerRevokeShare, ownerShareStatus, type ShareDeps } from "@/lib/share-owner.server";
import { hashShareToken, importShareKey, encryptShareToken, generateShareToken } from "@/lib/share-token.server";
import { shareInputSchema } from "@/lib/share-schema";
import { pickTrustedOrigin } from "@/lib/share-origin.server";

const K1 = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const K2 = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100";
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";
const ORIGIN = "http://localhost:8080";
type Story = { owner: string; saved: boolean; deleted?: boolean };
type Share = { story: string; hash: string; cipher: string; revoked: boolean };

// In-memory model of the share_* RPC contracts (same statuses as the SQL functions).
function fakeDb(stories: Record<string, Story>) {
  const shares: Share[] = [];
  const check = (o: string, s: string) => { const st = stories[s]; if (!st || st.owner !== o) return "not_found"; if (st.deleted) return "deleted"; if (!st.saved) return "incomplete"; return null; };
  const rpc: ShareDeps["rpc"] = vi.fn(async (fn, a: any) => {
    await Promise.resolve();
    if (fn === "share_revoke") { const st = stories[a._story]; if (!st || st.owner !== a._owner) return { data: "not_found", error: null }; if (st.deleted) return { data: "deleted", error: null };
      const act = shares.filter((x) => x.story === a._story && !x.revoked); act.forEach((x) => (x.revoked = true)); return { data: act.length ? "revoked" : "not_shared", error: null }; }
    const bad = check(a._owner, a._story);
    const active = shares.find((x) => x.story === a._story && !x.revoked);
    if (fn === "share_status") return { data: [bad ? { status: bad, token_ciphertext: null } : active ? { status: "shared", token_ciphertext: active.cipher } : { status: "not_shared", token_ciphertext: null }], error: null };
    if (bad) return { data: [{ status: bad, share_id: null, token_ciphertext: null }], error: null };
    if (active) return { data: [{ status: "existing", share_id: "x", token_ciphertext: active.cipher }], error: null };
    shares.push({ story: a._story, hash: a._hash, cipher: a._cipher, revoked: false });
    return { data: [{ status: "created", share_id: "x", token_ciphertext: a._cipher }], error: null };
  });
  return { rpc, shares };
}
const S = "11111111-2222-4333-8444-555555555555";
const setup = (story: Partial<Story> = {}) => { const db = fakeDb({ [S]: { owner: A, saved: true, ...story } }); return { db, deps: { rpc: db.rpc, keyHex: K1, origin: ORIGIN } as ShareDeps }; };
const tokenOf = (url: string | null) => url!.split("/s/")[1]!;

describe("input", () => {
  it("strips a browser-supplied owner id and requires a uuid", () => {
    expect(shareInputSchema.parse({ storyId: S, ownerId: B, _owner: B })).toEqual({ storyId: S });
    expect(() => shareInputSchema.parse({ storyId: "nope" })).toThrow();
  });
});

describe("authorization", () => {
  it.each([["foreign", { owner: B }], ["incomplete", { saved: false }], ["deleted / pending deletion", { deleted: true }]])("%s story is unavailable everywhere", async (_n, st) => {
    const { deps, db } = setup(st);
    expect(await ownerShareStatus(deps, A, S)).toEqual({ status: "unavailable" });
    expect(await ownerCreateShare(deps, A, S)).toEqual({ status: "unavailable" });
    // share_revoke has no completion check (an incomplete story can never have a share): it reports not_shared.
    expect(await ownerRevokeShare(deps, A, S)).toEqual({ status: _n === "incomplete" ? "not_shared" : "unavailable" });
    expect(db.shares).toHaveLength(0);
  });
  it("owner id passed to RPCs is the caller's verified id", async () => {
    const { deps, db } = setup();
    await ownerCreateShare(deps, A, S);
    expect((db.rpc as any).mock.calls[0][1]._owner).toBe(A);
  });
});

describe("lifecycle", () => {
  it("create, repeat, status, revoke, repeat revoke, reshare", async () => {
    const { deps, db } = setup();
    expect(await ownerShareStatus(deps, A, S)).toEqual({ status: "not_shared" });
    const c1 = await ownerCreateShare(deps, A, S);
    expect(c1).toMatchObject({ status: "created", linkProblem: null });
    const url = (c1 as any).url as string;
    expect(url.startsWith(`${ORIGIN}/s/`)).toBe(true);
    expect(tokenOf(url)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await hashShareToken(tokenOf(url))).toBe(db.shares[0]!.hash);
    expect(await ownerCreateShare(deps, A, S)).toEqual({ status: "existing", url, linkProblem: null });
    expect(await ownerShareStatus(deps, A, S)).toEqual({ status: "shared", url, linkProblem: null });
    expect(db.shares).toHaveLength(1);
    expect(await ownerRevokeShare(deps, A, S)).toEqual({ status: "revoked" });
    expect(await ownerRevokeShare(deps, A, S)).toEqual({ status: "not_shared" });
    const c2 = await ownerCreateShare(deps, A, S);
    expect(c2.status).toBe("created");
    expect((c2 as any).url).not.toBe(url);
  });
  it("concurrent creates all return the one persisted link", async () => {
    const { deps, db } = setup();
    const rs = await Promise.all(Array.from({ length: 6 }, () => ownerCreateShare(deps, A, S)));
    const urls = new Set(rs.map((r: any) => r.url));
    expect(urls.size).toBe(1);
    expect(db.shares).toHaveLength(1);
    expect(await hashShareToken(tokenOf([...urls][0] as string))).toBe(db.shares[0]!.hash);
  });
  it("status never writes", async () => {
    const { deps, db } = setup();
    await ownerShareStatus(deps, A, S);
    expect(db.shares).toHaveLength(0);
    expect((db.rpc as any).mock.calls.map((c: any) => c[0])).toEqual(["share_status"]);
  });
});

describe("key problems", () => {
  it.each([[undefined], ["bad"]])("missing/invalid key (%s): create writes nothing, status still says shared, revoke works", async (k) => {
    const { deps, db } = setup();
    await ownerCreateShare(deps, A, S);
    const broken = { ...deps, keyHex: k as string | undefined };
    expect(await ownerCreateShare(broken, A, S)).toEqual({ status: "not_configured" });
    expect(db.shares).toHaveLength(1);
    expect(await ownerShareStatus(broken, A, S)).toEqual({ status: "shared", url: null, linkProblem: "key_unavailable" });
    expect(await ownerShareStatus({ ...broken }, A, "22222222-2222-4333-8444-555555555555")).toEqual({ status: "unavailable" });
    expect(await ownerRevokeShare({ rpc: deps.rpc }, A, S)).toEqual({ status: "revoked" });
  });
  it("changed key: existing share reported undecryptable and not replaced", async () => {
    const { deps, db } = setup();
    await ownerCreateShare(deps, A, S);
    const changed = { ...deps, keyHex: K2 };
    expect(await ownerShareStatus(changed, A, S)).toEqual({ status: "shared", url: null, linkProblem: "cannot_decrypt" });
    expect(await ownerCreateShare(changed, A, S)).toEqual({ status: "existing", url: null, linkProblem: "cannot_decrypt" });
    expect(db.shares).toHaveLength(1);
    expect(db.shares[0]!.revoked).toBe(false);
  });
  it("a token not persisted by the database is never returned", async () => {
    const k = await importShareKey(K1), other = generateShareToken();
    const otherCipher = await encryptShareToken(other, S, k);
    const deps: ShareDeps = { keyHex: K1, origin: ORIGIN, rpc: async () => ({ data: [{ status: "created", share_id: "x", token_ciphertext: otherCipher }], error: null }) };
    const r = await ownerCreateShare(deps, A, S);
    expect(r).toEqual({ status: "existing", url: `${ORIGIN}/s/${other}`, linkProblem: null });
  });
});

describe("errors and origin", () => {
  it("database errors are generic and retryable", async () => {
    const deps: ShareDeps = { keyHex: K1, origin: ORIGIN, rpc: async () => ({ data: null, error: { code: "08006" } }) };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await ownerShareStatus(deps, A, S)).toEqual({ status: "error" });
    expect(await ownerCreateShare(deps, A, S)).toEqual({ status: "error" });
    expect(await ownerRevokeShare(deps, A, S)).toEqual({ status: "error" });
  });
  it("untrusted origin gives no URL but keeps the share", async () => {
    const { deps } = setup();
    expect(await ownerCreateShare({ ...deps, origin: null }, A, S)).toEqual({ status: "created", url: null, linkProblem: "origin_unavailable" });
  });
  it("only exact allow-listed origins are trusted", () => {
    // Synthetic deployment origin, configured the same way as SHARE_PUBLIC_ORIGIN.
    const DEPLOYED = "https://preview.portfolio.example";
    expect(pickTrustedOrigin(DEPLOYED, DEPLOYED)).toBe(DEPLOYED);
    expect(pickTrustedOrigin("https://evil.example", undefined)).toBeNull();
    expect(pickTrustedOrigin(`${DEPLOYED}.evil.example`, DEPLOYED)).toBeNull();
    expect(pickTrustedOrigin(null, undefined)).toBeNull();
    expect(pickTrustedOrigin("https://stories.example", "https://stories.example")).toBe("https://stories.example");
    expect(pickTrustedOrigin("http://stories.example", "http://stories.example")).toBeNull();
  });
});
