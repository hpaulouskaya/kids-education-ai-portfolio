import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseIllustrationInput, type IllustrationResult } from "./illustration-schema";

// Auth middleware runs first; identity comes only from the verified session (context.userId).
export const generateSceneIllustration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  // Oversized lists are rejected before the schema walks them, and before any quota reservation or paid call.
  .inputValidator((d: unknown) => parseIllustrationInput(d))
  .handler(async ({ data, context }): Promise<IllustrationResult> => {
    const { generateIllustrationForUser } = await import("./ai-guard.server");
    return generateIllustrationForUser(data, context.userId);
  });
