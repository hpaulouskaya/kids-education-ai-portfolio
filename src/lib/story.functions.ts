import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { storyInputSchema, type GenerateResult } from "./story-schema";

// Auth middleware runs first; identity comes only from the verified session (context.userId).
export const generateStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => storyInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<GenerateResult> => {
    const { generateStoryForUser } = await import("./ai-guard.server");
    return generateStoryForUser(data, context.userId);
  });
