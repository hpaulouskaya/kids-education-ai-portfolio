// Server-only share-token cryptography (Web Crypto only; no extra dependencies).
// Token: 32 random bytes, unpadded base64url (43 chars). Hash: SHA-256 hex of the exact token string.
// Ciphertext: AES-256-GCM, fresh 96-bit nonce, AAD bound to the canonical story id, format v1.<nonce>.<ct+tag>.

export type ShareKeyProblem = "missing" | "invalid";
export class ShareKeyError extends Error {
  constructor(readonly problem: ShareKeyProblem) { super(`share key ${problem}`); this.name = "ShareKeyError"; }
}
export class ShareCipherError extends Error {
  constructor(readonly reason: "malformed" | "unsupported_version" | "decrypt_failed") { super(`share ciphertext ${reason}`); this.name = "ShareCipherError"; }
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const B64U_RE = /^[A-Za-z0-9_-]+$/;
const enc = new TextEncoder();

function webCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.getRandomValues || !c.subtle) throw new Error("Web Crypto unavailable");
  return c;
}

export function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  if (!B64U_RE.test(s) || s.length % 4 === 1) throw new ShareCipherError("malformed");
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function generateShareToken(): string {
  const bytes = new Uint8Array(32);
  webCrypto().getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashShareToken(token: string): Promise<string> {
  const d = new Uint8Array(await webCrypto().subtle.digest("SHA-256", enc.encode(token)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Validates a 64-hex-char key and imports it as a non-extractable AES-GCM key. */
export async function importShareKey(hex: string | undefined | null): Promise<CryptoKey> {
  if (!hex) throw new ShareKeyError("missing");
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new ShareKeyError("invalid");
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) raw[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return webCrypto().subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function aad(storyId: string): Uint8Array<ArrayBuffer> {
  const id = storyId.toLowerCase();
  if (!UUID_RE.test(id)) throw new ShareCipherError("malformed");
  return new Uint8Array(enc.encode(`kea-share:v1:${id}`));
}

export async function encryptShareToken(token: string, storyId: string, key: CryptoKey): Promise<string> {
  const iv = new Uint8Array(12);
  webCrypto().getRandomValues(iv);
  const ct = new Uint8Array(await webCrypto().subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(storyId), tagLength: 128 }, key, enc.encode(token)));
  return `v1.${toBase64Url(iv)}.${toBase64Url(ct)}`;
}

export async function decryptShareToken(cipher: string, storyId: string, key: CryptoKey): Promise<string> {
  if (typeof cipher !== "string" || cipher.length > 512) throw new ShareCipherError("malformed");
  const parts = cipher.split(".");
  if (parts.length !== 3) throw new ShareCipherError("malformed");
  if (parts[0] !== "v1") throw new ShareCipherError("unsupported_version");
  const iv = fromBase64Url(parts[1]!), ct = fromBase64Url(parts[2]!);
  if (iv.length !== 12 || ct.length < 17) throw new ShareCipherError("malformed");
  let plain: ArrayBuffer;
  try {
    plain = await webCrypto().subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad(storyId), tagLength: 128 }, key, ct);
  } catch { throw new ShareCipherError("decrypt_failed"); }
  const token = new TextDecoder().decode(plain);
  if (!TOKEN_RE.test(token)) throw new ShareCipherError("decrypt_failed");
  return token;
}
