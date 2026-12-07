import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { generateStory } from "./story.functions";
import { currentAccount, takeTicket, ticketValid } from "./local-lifecycle";
import { ANON, storyStore } from "./story-store";
import type { StoryInput } from "./story-schema";
import { aiAccessMessage, isAuthRejection, signInMessage, type AiAccessCode, type AiAccessPlace } from "./ai-access";

export function useGenerateStory(place: AiAccessPlace = "form") {
  const fn = useServerFn(generateStory);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<AiAccessCode | null>(null);
  const [lang, setLang] = useState<string>("en");

  function fail(c: AiAccessCode | null, msg: string) { setCode(c); setError(msg); return false; }

  async function run(input: StoryInput): Promise<boolean> {
    if (loading) return false;
    setLoading(true);
    setError(null);
    setCode(null);
    setLang(input.language);
    try {
      const account = await currentAccount();
      // Inputs are saved first, so they survive a sign-in detour; existing drafts are only replaced on success.
      // They are stamped with the account (or as anonymous); another owner's workspace is discarded first.
      storyStore.setInputs(input, account.id ?? ANON);
      const ticket = takeTicket(account);
      if (!account.signedIn) return fail("auth_required", signInMessage(place, input.language));
      const res = await fn({ data: input });
      // Identity, workspace or draft changed while waiting: the result belongs to nobody here.
      if (!(await ticketValid(ticket))) return false;
      if (!res.ok) return fail(res.code ?? null, res.code ? aiAccessMessage("story", res.code, input.language) : res.error);
      storyStore.setDraft(res.story, account.id ?? ANON, "ai");
      return true;
    } catch (e) {
      if (isAuthRejection(e)) return fail("auth_required", signInMessage(place, input.language));
      return fail(null, "Couldn't reach the story service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }
  return { run, loading, error, code, lang };
}
