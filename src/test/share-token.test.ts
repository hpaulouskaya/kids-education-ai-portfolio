// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  generateShareToken, hashShareToken, importShareKey, encryptShareToken, decryptShareToken,
  ShareKeyError, ShareCipherError, TOKEN_RE,
} from "@/lib/share-token.server";

// Disposable test keys only.
const K1 = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const K2 = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100";
const S = "6f1c2a1e-1111-4222-8333-944445555666", S2 = "6f1c2a1e-1111-4222-8333-944445555667";

afterEach(() => vi.restoreAllMocks());

describe("token generation", () => {
  it("is 43 base64url chars, unique", () => {
    const a = generateShareToken(), b = generateShareToken();
    expect(a).toMatch(TOKEN_RE); expect(a).toHaveLength(43); expect(a).not.toBe(b);
  });
  it("uses crypto.getRandomValues with 32 bytes and never Math.random", () => {
    const g = vi.spyOn(globalThis.crypto, "getRandomValues"), m = vi.spyOn(Math, "random");
    generateShareToken();
    expect(g).toHaveBeenCalledTimes(1);
    expect((g.mock.calls[0]![0] as Uint8Array).length).toBe(32);
    expect(m).not.toHaveBeenCalled();
  });
});

describe("hashing", () => {
  it("matches SHA-256 known vectors as lowercase hex", async () => {
    expect(await hashShareToken("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(await hashShareToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await hashShareToken(generateShareToken())).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("keys", () => {
  it("rejects missing and invalid keys", async () => {
    await expect(importShareKey(undefined)).rejects.toMatchObject({ problem: "missing" });
    await expect(importShareKey("")).rejects.toBeInstanceOf(ShareKeyError);
    await expect(importShareKey("zz".repeat(32))).rejects.toMatchObject({ problem: "invalid" });
    await expect(importShareKey(K1.slice(2))).rejects.toMatchObject({ problem: "invalid" });
  });
});

describe("encryption", () => {
  it("round-trips, matches DB format, uses a fresh nonce", async () => {
    const k = await importShareKey(K1), t = generateShareToken();
    const c1 = await encryptShareToken(t, S, k), c2 = await encryptShareToken(t, S, k);
    expect(c1).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(c1.length).toBeLessThanOrEqual(512);
    expect(c1.split(".")[1]).not.toBe(c2.split(".")[1]);
    expect(await decryptShareToken(c1, S, k)).toBe(t);
    expect(await decryptShareToken(c2, S.toUpperCase(), k)).toBe(t); // canonical id
  });
  it("rejects AAD mismatch, tampering and wrong key", async () => {
    const k = await importShareKey(K1), t = generateShareToken(), c = await encryptShareToken(t, S, k);
    await expect(decryptShareToken(c, S2, k)).rejects.toMatchObject({ reason: "decrypt_failed" });
    const [v, n, body] = c.split(".") as [string, string, string];
    const flipped = body.slice(0, 5) + (body[5] === "A" ? "B" : "A") + body.slice(6);
    await expect(decryptShareToken(`${v}.${n}.${flipped}`, S, k)).rejects.toMatchObject({ reason: "decrypt_failed" });
    await expect(decryptShareToken(c, S, await importShareKey(K2))).rejects.toMatchObject({ reason: "decrypt_failed" });
  });
  it("rejects malformed and unsupported ciphertext", async () => {
    const k = await importShareKey(K1), c = await encryptShareToken(generateShareToken(), S, k);
    for (const bad of ["", "plain", "v1.abc", "v1..x", `v1.${"A".repeat(4)}.${c.split(".")[2]}`, `${c}.extra`, "v1.!!.??", "x".repeat(600)])
      await expect(decryptShareToken(bad, S, k)).rejects.toBeInstanceOf(ShareCipherError);
    await expect(decryptShareToken(c.replace(/^v1/, "v2"), S, k)).rejects.toMatchObject({ reason: "unsupported_version" });
  });
});
