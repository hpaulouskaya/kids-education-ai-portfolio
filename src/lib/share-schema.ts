import { z } from "zod";

// Client-safe input/result contracts for owner sharing. Owner identity never comes from input:
// unknown keys (e.g. ownerId) are stripped, and the server uses the verified session only.
export const shareInputSchema = z.object({ storyId: z.string().uuid() });
export type ShareInput = z.infer<typeof shareInputSchema>;

/** Why an active share has no usable link right now (the share itself still exists). */
export type LinkProblem = "key_unavailable" | "cannot_decrypt" | "origin_unavailable";

export type ShareStatusResult =
  | { status: "not_shared" }
  | { status: "shared"; url: string | null; linkProblem: LinkProblem | null }
  | { status: "unavailable" } // not found, someone else's, incomplete or deleted (deliberately indistinguishable)
  | { status: "error" }; // temporary failure; safe to retry

export type CreateShareResult =
  | { status: "created" | "existing"; url: string | null; linkProblem: LinkProblem | null }
  | { status: "not_configured" } // no valid server key: nothing was written
  | { status: "unavailable" }
  | { status: "error" };

export type RevokeShareResult = { status: "revoked" | "not_shared" | "unavailable" | "error" };

/** Never throws: a missing or non-string token becomes "" and is answered "unavailable" by the server. */
export const parseSharedStoryInput = (d: unknown): { token: string } => {
  const t = (d as { token?: unknown } | null)?.token;
  return { token: typeof t === "string" && t.length <= 100 ? t : "" };
};

export type SharedScene = {
  position: number;
  text: string;
  illustration: { emoji: string; caption: string; tone: 1 | 2 | 3 | 4 };
  labels?: string[];
};
export type SharedStoryResult =
  | {
      status: "ok";
      story: { title: string; language: "en" | "ru"; scenes: SharedScene[]; discussionQuestions: string[] };
      images: { position: number; url: string }[];
      expiresAt: string; // signed image URLs stop working at this time; fetch again to renew
    }
  | { status: "unavailable" } // any reason; deliberately indistinguishable
  | { status: "error" }; // temporary failure; safe to retry
