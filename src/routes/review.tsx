import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Story } from "@/data/mockStory";
import { SceneIllustrationPreview } from "@/components/SceneIllustrationPreview";
import { SceneLabels } from "@/components/SceneLabels";
import { ExperimentExport } from "@/components/ExperimentExport"; // TEMPORARY M4.4D
import { generateSceneIllustration } from "@/lib/illustration.functions";
import { ANON, storyStore } from "@/lib/story-store";
import { useLocalWorkspace } from "@/lib/use-local-owner";
import { LocalHiddenNotice } from "@/components/LocalHiddenNotice";
import { useGenerateStory } from "@/lib/use-generate-story";
import { AiAccessNotice } from "@/components/AiAccessNotice";
import { ExampleStoryNotice } from "@/components/ExampleStoryNotice";
import { exampleImageFor } from "@/data/goldenExampleStory";

export const Route = createFileRoute("/review")({
  head: () => ({
    meta: [
      { title: "Review your story — Stories for Growing Minds" },
      { name: "description", content: "Read and approve the generated story before sharing it with your child." },
      { property: "og:title", content: "Review your story" },
      { property: "og:description", content: "Parent review before reading with your child." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Review,
});

/** Nothing is read from the browser until the session is known and the content belongs to it. */
function Review() {
  const ws = useLocalWorkspace();
  if (ws.access === "loading") return null;
  if (ws.access === "hidden") return <LocalHiddenNotice redirect="/review" />;
  return <ReviewContent key={ws.epoch} owner={ws.identity ?? ANON} />;
}

function ReviewContent({ owner }: { owner: string }) {
  const navigate = useNavigate();
  const [story, setStory] = useState<Story | null | undefined>(undefined);
  const [draftId, setDraftId] = useState<string | null>(null);
  // Built-in example: fixed pictures, and nothing that generates, redraws or exports.
  const [example, setExample] = useState(false);
  const [scene1Version, setScene1Version] = useState(0);
  const { run, loading, error, code, lang } = useGenerateStory("review");
  const generateIllustration = useServerFn(generateSceneIllustration);

  useEffect(() => { setStory(storyStore.getDraft()); setDraftId(storyStore.getDraftId()); setExample(storyStore.getSource() === "example"); }, []);

  if (story === undefined) return null;
  if (!story) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <h1 className="text-3xl font-semibold">No story to review yet</h1>
        <Button asChild size="lg" className="mt-8 h-14 rounded-2xl px-8 text-base font-bold">
          <Link to="/">Back to the form</Link>
        </Button>
      </main>
    );
  }

  async function regenerate() {
    const inputs = storyStore.getInputs();
    if (!inputs) return navigate({ to: "/" });
    if (example) return;
    if (await run(inputs)) { setStory(storyStore.getDraft()); setDraftId(storyStore.getDraftId()); }
  }

  return (
    <main className="mx-auto max-w-2xl px-5 py-8 sm:py-12">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Parent review</p>
      <h1 className="mt-3 text-3xl font-semibold leading-tight sm:text-4xl">{story.title}</h1>
      <p className="mt-3 text-muted-foreground">Please read the whole story before sharing it with your child.</p>
      {example && <ExampleStoryNotice className="mt-4" />}

      <div className="mt-8 space-y-4 rounded-3xl bg-card p-6 shadow-soft sm:p-8">
        {story.scenes.map((s, i) => (
          <div key={s.id}>
            <div className="flex gap-4">
              <span className="text-2xl" aria-hidden>{s.illustration.emoji}</span>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Scene {s.id}</p>
                <p className="whitespace-pre-line leading-relaxed">{s.text}</p>
              </div>
            </div>
            {example ? (
              <ExamplePicture src={exampleImageFor(story, s.id)} sceneId={s.id} caption={s.illustration.caption} />
            ) : (
              <SceneIllustrationPreview story={story} draftId={draftId} generate={generateIllustration} sceneIndex={i}
                {...(i === 0 ? { onGenerated: () => setScene1Version((v) => v + 1) } : { scene1Version })} />
            )}
            {s.labels?.length ? <div className="mt-3 pl-10"><SceneLabels labels={s.labels} /></div> : null}
          </div>
        ))}
        <div className="border-t border-border pt-4">
          <p className="text-sm font-semibold">Discussion questions</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {story.discussionQuestions.map((q, i) => <li key={i}>{q}</li>)}
          </ol>
        </div>
      </div>

      {error && <AiAccessNotice className="mt-4" message={error} code={code} lang={lang} redirect="/review" />}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Button size="lg" className="h-12 flex-1 rounded-2xl font-bold" disabled={loading}
          onClick={() => { if (storyStore.getOwner() !== owner) return; storyStore.approveDraft(); navigate({ to: "/story" }); }}>
          Approve & Read
        </Button>
        {!example && (
          <Button variant="outline" size="lg" className="h-12 flex-1 rounded-2xl" disabled={loading} onClick={regenerate}>
            {loading ? "Writing a new story…" : "Regenerate"}
          </Button>
        )}
        <Button asChild variant={example ? "outline" : "ghost"} size="lg" className="h-12 flex-1 rounded-2xl">
          <Link to="/" disabled={loading}>{example ? "Create Your Own Story" : "Edit Inputs"}</Link>
        </Button>
      </div>
      {!example && <ExperimentExport story={story} draftId={draftId} />}
    </main>
  );
}

/** Permanent picture of the built-in example; same frame as a generated preview, without any drawing control. */
function ExamplePicture({ src, sceneId, caption }: { src: string | null; sceneId: number; caption: string }) {
  if (!src) return null;
  return (
    <div className="mt-4 pl-10">
      <img src={src} alt={`Illustration for scene ${sceneId}: ${caption}`} width={1024} height={683} className="aspect-[3/2] w-full rounded-2xl object-cover" />
    </div>
  );
}
