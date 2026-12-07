// TEMPORARY (M4.4D): downloads story + scene 1 picture + its saved metadata for the reference experiment.
// Local only: reads sessionStorage/IndexedDB, never calls a server. Remove this file and its one use in review.tsx to undo.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Story } from "@/data/mockStory";
import { loadIllustration } from "@/lib/illustration-store";
import { currentAccount, takeTicket, ticketValid } from "@/lib/local-lifecycle";
import { ANON, storyStore } from "@/lib/story-store";

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || "image/png"};base64,${btoa(bin)}`;
}

export async function buildExperimentExport(story: Story, draftId: string | null) {
  if (!draftId) throw new Error("No story draft found.");
  const s1 = await loadIllustration(draftId, 1, storyStore.getOwner() ?? ANON); // owner-checked read
  if (!s1) throw new Error("Scene 1 has no saved illustration. Draw scene 1 first.");
  const chars = s1.meta?.characters;
  if (!Array.isArray(chars) || !chars.length) throw new Error("Scene 1 has no saved character descriptions. Redraw scene 1, then export.");
  return {
    kind: "kea-reference-experiment",
    version: 1,
    exportedAt: new Date().toISOString(),
    draftId,
    story: {
      title: story.title,
      language: story.language ?? null,
      childAge: story.childAge,
      scenes: story.scenes.map((s) => ({ id: s.id, text: s.text, caption: s.illustration.caption, tone: s.illustration.tone, emoji: s.illustration.emoji })),
      discussionQuestions: story.discussionQuestions,
    },
    scene1: {
      createdAt: s1.createdAt,
      mimeType: s1.blob.type,
      sizeBytes: s1.blob.size,
      meta: s1.meta ?? null,
      imageDataUrl: await blobToDataUrl(s1.blob),
    },
    characters: chars,
  };
}

export function ExperimentExport({ story, draftId }: { story: Story; draftId: string | null }) {
  const [error, setError] = useState<string | null>(null);
  async function onClick() {
    setError(null);
    try {
      const ticket = takeTicket(await currentAccount());
      const data = await buildExperimentExport(story, draftId);
      if (!(await ticketValid(ticket))) return; // identity or draft changed: nothing is downloaded
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `experiment-${story.title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.");
    }
  }
  return (
    <div className="mt-6 space-y-2">
      <Button variant="ghost" size="sm" className="rounded-xl text-muted-foreground" onClick={onClick}>Export for experiment</Button>
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    </div>
  );
}
