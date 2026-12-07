import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SceneIllustration } from "@/components/SceneIllustration";
import { StoryReaderView } from "@/components/StoryReaderView";
import { ShareStoryCard } from "@/components/ShareStoryCard";
import type { Story } from "@/data/mockStory";
import { downloadSceneImage, fetchCloudStory, listSceneImages, type CloudStoryResult } from "@/lib/cloud-read";

// Read-only cloud Reader. Never renders CloudSaveCard or touches local story/illustration stores.
/** Shows nothing private without an identity; keyed remount isolates accounts and stories. */
export function CloudStoryGate({ userId, storyId }: { userId: string | null; storyId: string }) {
  if (!userId) return null;
  return <CloudStoryReader key={`${userId}:${storyId}`} userId={userId} storyId={storyId} />;
}

function Message({ title, body, retry }: { title: string; body: string; retry?: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-5 py-20 text-center" role={retry ? "alert" : undefined}>
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-muted-foreground">{body}</p>
      <div className="mt-8 flex justify-center gap-3">
        {retry && <Button size="lg" className="h-12 rounded-2xl px-6" onClick={retry}>Try again</Button>}
        <Button asChild size="lg" variant="outline" className="h-12 rounded-2xl px-6"><Link to="/my-stories">My Stories</Link></Button>
        <Button asChild size="lg" variant="outline" className="h-12 rounded-2xl px-6"><Link to="/">Back home</Link></Button>
      </div>
    </main>
  );
}

function CloudStoryReader({ userId, storyId }: { userId: string; storyId: string }) {
  const [res, setRes] = useState<CloudStoryResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setRes(null);
    fetchCloudStory(storyId).then((r) => { if (live) setRes(r); });
    return () => { live = false; };
  }, [storyId, attempt]);

  if (!res) return <p className="px-5 py-20 text-center text-muted-foreground" role="status">Opening story…</p>;
  switch (res.kind) {
    case "invalid_id":
    case "not_found":
      return <Message title="Story not found" body="This story isn't available in your account." />;
    case "unsupported":
      return <Message title="This story can't be opened" body="It was saved in a format this version can't read." />;
    case "error":
      return <Message title="Couldn't open the story" body="Please check your connection and try again." retry={() => setAttempt((a) => a + 1)} />;
    case "ok":
      return <CloudStoryWithImages userId={userId} storyId={storyId} story={res.story} />;
  }
}

type Images = { urls: Record<number, string>; failed: boolean; listed: boolean };

function CloudStoryWithImages({ userId, storyId, story }: { userId: string; storyId: string; story: Story }) {
  const [img, setImg] = useState<Images>({ urls: {}, failed: false, listed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const created: string[] = [];
    setImg({ urls: {}, failed: false, listed: false });
    listSceneImages(userId, storyId)
      .then((scenes) => {
        if (!live) return;
        setImg((s) => ({ ...s, listed: true }));
        for (const n of scenes) {
          downloadSceneImage(userId, storyId, n)
            .then((blob) => {
              const url = URL.createObjectURL(blob);
              if (!live) return URL.revokeObjectURL(url); // late response: clean up, never show
              created.push(url);
              setImg((s) => ({ ...s, urls: { ...s.urls, [n]: url } }));
            })
            .catch(() => { if (live) setImg((s) => ({ ...s, failed: true })); });
        }
      })
      .catch(() => { if (live) setImg((s) => ({ ...s, failed: true, listed: true })); });
    return () => { live = false; created.forEach((u) => URL.revokeObjectURL(u)); };
  }, [userId, storyId, attempt]);

  const notice = img.failed ? (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted p-3 text-sm" role="alert">
      <span>Some pictures couldn't load.</span>
      <Button size="sm" variant="outline" className="rounded-xl" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
    </div>
  ) : null;

  return (
    <StoryReaderView
      story={story}
      topSlot={<>{notice}<ShareStoryCard userId={userId} storyId={storyId} language={story.language ?? "en"} /></>}
      backLink={{ to: "/my-stories", label: "← My Stories" }}
      renderImage={(sceneId, illustration) => {
        const url = img.urls[sceneId];
        if (!url) return <SceneIllustration illustration={illustration} />;
        return (
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl" role="img" aria-label={`Illustration: ${illustration.caption}`}>
            <img src={url} alt={illustration.caption} className="h-full w-full object-cover" />
          </div>
        );
      }}
    />
  );
}
