import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { shareInputSchema, parseSharedStoryInput, type CreateShareResult, type RevokeShareResult, type SharedStoryResult, type ShareStatusResult } from "./share-schema";

// Owner sharing server functions. Owner = verified session user only; POST + no-store because responses hold secret links.
async function deps() {
  const { getRequestHeader, setResponseHeader } = await import("@tanstack/react-start/server");
  setResponseHeader("Cache-Control", "no-store, private");
  setResponseHeader("Referrer-Policy", "no-referrer");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { pickTrustedOrigin } = await import("./share-origin.server");
  return {
    rpc: (fn: "share_status" | "share_create" | "share_revoke", args: Record<string, unknown>) =>
      supabaseAdmin.rpc(fn as never, args as never) as unknown as Promise<{ data: unknown; error: { code?: string } | null }>,
    keyHex: process.env["SHARE_TOKEN_KEY"],
    origin: pickTrustedOrigin(getRequestHeader("origin"), process.env["SHARE_PUBLIC_ORIGIN"]),
  };
}

export const getShareStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => shareInputSchema.parse(d))
  .handler(async ({ data, context }): Promise<ShareStatusResult> => {
    const { ownerShareStatus } = await import("./share-owner.server");
    try { return await ownerShareStatus(await deps(), context.userId, data.storyId); }
    catch { console.error("[share] status threw"); return { status: "error" }; }
  });

export const createShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => shareInputSchema.parse(d))
  .handler(async ({ data, context }): Promise<CreateShareResult> => {
    const { ownerCreateShare } = await import("./share-owner.server");
    try { return await ownerCreateShare(await deps(), context.userId, data.storyId); }
    catch { console.error("[share] create threw"); return { status: "error" }; }
  });

export const revokeShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => shareInputSchema.parse(d))
  .handler(async ({ data, context }): Promise<RevokeShareResult> => {
    const { ownerRevokeShare } = await import("./share-owner.server");
    try { return await ownerRevokeShare(await deps(), context.userId, data.storyId); }
    catch { console.error("[share] revoke threw"); return { status: "error" }; }
  });

// Public: callable signed out or by a non-owner. Only the token is accepted; everything privileged comes from share_resolve.
export const getSharedStory = createServerFn({ method: "POST" })
  .inputValidator(parseSharedStoryInput)
  .handler(async ({ data }): Promise<SharedStoryResult> => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store, private");
    setResponseHeader("Referrer-Policy", "no-referrer");
    const { getSharedStoryForToken } = await import("./share-recipient.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { recipientDeps } = await import("./share-recipient.server");
    return getSharedStoryForToken(recipientDeps(supabaseAdmin as never), data.token);
  });
