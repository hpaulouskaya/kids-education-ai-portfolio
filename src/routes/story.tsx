import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SceneIllustration } from "@/components/SceneIllustration";
import { StoryReaderView } from "@/components/StoryReaderView";
import { CloudSaveCard } from "@/components/CloudSaveCard";
import type { Story, StoryScene } from "@/data/mockStory";
import { loadIllustration } from "@/lib/illustration-store";
import { ANON, storyStore } from "@/lib/story-store";
import { useLocalWorkspace } from "@/lib/use-local-owner";
import { LocalHiddenNotice } from "@/components/LocalHiddenNotice";
import { useLocalCloudState, type Removed } from "@/lib/use-local-cloud-state";
import { useSession } from "@/lib/use-session";
import { ExampleStoryNotice } from "@/components/ExampleStoryNotice";
import { exampleImageFor } from "@/data/goldenExampleStory";

export const Route = createFileRoute("/story")({
  head: () => ({
    meta: [
      { title: "Your story — Stories for Growing Minds" },
      { name: "description", content: "Read a personalized six-scene story with discussion questions for parents and kids." },
      { property: "og:title", content: "Your personalized story" },
      { property: "og:description", content: "A personalized story with parent-child discussion questions." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StoryReaderGate,
});

const Opening = () => <p className="px-5 py-20 text-center text-muted-foreground" role="status">Opening story…</p>;

/** Nothing is read from the browser until the session is known and the content belongs to it. */
function StoryReaderGate() {
  const ws = useLocalWorkspace();
  if (ws.access === "loading") return <Opening />;
  if (ws.access === "hidden") return <LocalHiddenNotice redirect="/story" />;
  return <OwnedStoryReader key={ws.epoch} />;
}

function OwnedStoryReader() {
  const [story, setStory] = useState<Story | null | undefined>(undefined);
  const [draftId, setDraftId] = useState<string | null>(null);
  // Built-in example: fixed pictures, never checked against or saved to an account.
  const [example, setExample] = useState(false);
  useEffect(() => { setStory(storyStore.getApproved()); setDraftId(storyStore.getDraftId()); setExample(storyStore.getSource() === "example"); }, []);
  const session = useSession();
  const userId = session?.user.id ?? null;
  const cloud = useLocalCloudState(story ?? null, example ? null : userId, story ? draftId : null);

  if (story === undefined) return null;
  if (cloud.removed) return <RemovedMessage removed={cloud.removed} />;
  if (!story) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <h1 className="text-3xl font-semibold">No approved story yet</h1>
        <p className="mt-3 text-muted-foreground">Create a story and approve it first.</p>
        <Button asChild size="lg" className="mt-8 h-14 rounded-2xl px-8 text-base font-bold">
          <Link to="/">Back to the form</Link>
        </Button>
      </main>
    );
  }
  if (example) return <StoryReader story={story} draftId={null} example card={<ExampleStoryNotice className="mt-4" />} />;
  // No story content until sign-in has resolved and, when signed in, the deletion check has answered.
  if (session === undefined || (userId && (cloud.phase === "idle" || cloud.phase === "checking"))) {
    return <Opening />;
  }
  return <StoryReader story={story} draftId={draftId} card={<CloudSaveCard signedIn={!!session} phase={cloud.phase} onRetry={cloud.retry} />} />;
}

function RemovedMessage({ removed }: { removed: Removed }) {
  const pending = removed.kind === "deletion_pending";
  return (
    <main className="mx-auto max-w-xl px-5 py-20 text-center" role="status">
      <h1 className="text-3xl font-semibold">{pending ? "This story is being deleted" : "This story was deleted from My Stories."}</h1>
      <p className="mt-3 text-muted-foreground">
        {pending ? "Its deletion was started from My Stories, so it can't be read here." : "It can't be read or saved again."}
      </p>
      {removed.cleanup === "failed" && (
        <p className="mt-3 text-sm text-muted-foreground" role="alert">The copy on this device couldn't be fully cleared. Closing this tab removes it.</p>
      )}
      <div className="mt-8 flex justify-center gap-3">
        <Button asChild size="lg" className="h-12 rounded-2xl px-6"><Link to="/my-stories">My Stories</Link></Button>
        <Button asChild size="lg" variant="outline" className="h-12 rounded-2xl px-6"><Link to="/">Home</Link></Button>
      </div>
    </main>
  );
}

/** Saved AI illustration for one scene, falling back to the emoji card when none exists. */
function SceneImage({ draftId, sceneId, illustration, fixedUrl }: { draftId: string | null; sceneId: number; illustration: StoryScene["illustration"]; fixedUrl?: string | null }) {
  const [stored, setUrl] = useState<string | null>(null);
  const url = fixedUrl ?? stored; // the built-in example brings its own pictures; nothing is read from the device
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    let objUrl: string | null = null;
    loadIllustration(draftId, sceneId, storyStore.getOwner() ?? ANON)
      .then((rec) => {
        if (cancelled || !rec) return;
        objUrl = URL.createObjectURL(rec.blob);
        setUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [draftId, sceneId]);
  if (!url) return <SceneIllustration illustration={illustration} />;
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl" role="img" aria-label={`Illustration: ${illustration.caption}`}>
      <img src={url} alt={illustration.caption} className="h-full w-full object-cover" />
    </div>
  );
}

function StoryReader({ story, draftId, card, example = false }: { story: Story; draftId: string | null; card: ReactNode; example?: boolean }) {
  return (
    <StoryReaderView
      story={story}
      topSlot={card}
      renderImage={(sceneId, illustration) => (
        <SceneImage key={sceneId} draftId={draftId} sceneId={sceneId} illustration={illustration} fixedUrl={example ? exampleImageFor(story, sceneId) : null} />
      )}
    />
  );
}
