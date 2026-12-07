// Trusted origins for share links. The request Origin header is used only to pick one of these exact
// values; anything else yields no URL. SHARE_PUBLIC_ORIGIN (optional, comma-separated) adds deployment
// origins such as the published or custom domain.
// Portfolio edition: production-specific preview/project origins are not built in; configure them via
// SHARE_PUBLIC_ORIGIN instead. Only local development is built in.
const BUILT_IN = ["http://localhost:8080"];

function normalize(o: string): string | null {
  try { const u = new URL(o); return u.protocol === "https:" || u.hostname === "localhost" ? u.origin : null; } catch { return null; }
}

export function trustedOrigins(extra: string | undefined): string[] {
  const list = [...BUILT_IN];
  for (const e of (extra ?? "").split(",")) { const n = e.trim() && normalize(e.trim()); if (n) list.push(n); }
  return list;
}

export function pickTrustedOrigin(requestOrigin: string | null | undefined, extra: string | undefined): string | null {
  if (!requestOrigin) return null;
  const n = normalize(requestOrigin);
  return n && trustedOrigins(extra).includes(n) ? n : null;
}
