import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SceneIllustration } from "@/components/SceneIllustration";
import { StoryReaderView, type ReaderStory } from "@/components/StoryReaderView";
import type { SharedStoryResult } from "@/lib/share-schema";

// Read-only reader for a shared link. All authorization happens in getSharedStory on every call
// (first load and every image renewal). Nothing is stored in browser storage; state dies with the page.

export type FetchShared = (token: string) => Promise<SharedStoryResult>;

/** Max automatic renewals per page view; manual "Try again" resets it. */
export const MAX_AUTO_RENEWALS = 6;
/** Treat URLs as expired slightly early so a picture never starts loading just before it stops working. */
const EXPIRY_SKEW_MS = 30_000;

type Ok = { kind: "ok"; story: ReaderStory; language: "en" | "ru"; urls: Record<number, string>; expiresAt: number };
type State = { kind: "loading" } | { kind: "unavailable" } | { kind: "error" } | Ok;

/** Keyed by token: a different link always starts from an empty, loading reader. */
export function SharedStoryGate({ token, fetchShared }: { token: string; fetchShared: FetchShared }) {
  return <SharedStoryReader key={token} token={token} fetchShared={fetchShared} />;
}

function toOk(r: Extract<SharedStoryResult, { status: "ok" }>): Ok {
  const urls: Record<number, string> = {};
  for (const im of r.images) urls[im.position] = im.url;
  const exp = Date.parse(r.expiresAt);
  return {
    kind: "ok",
    language: r.story.language,
    story: {
      title: r.story.title,
      discussionQuestions: r.story.discussionQuestions,
      scenes: r.story.scenes.map((s) => ({ id: s.position, text: s.text, illustration: s.illustration, ...(s.labels ? { labels: s.labels } : {}) })),
    },
    urls,
    expiresAt: Number.isFinite(exp) ? exp : 0,
  };
}

function Message({ kind, retry }: { kind: "unavailable" | "error"; retry?: () => void }) {
  const t = kind === "unavailable"
    ? { en: "This story is unavailable. The link may no longer be active.", ru: "Эта история недоступна. Возможно, ссылка больше не активна." }
    : { en: "We couldn’t open the story. Please try again.", ru: "Не удалось открыть историю. Попробуйте ещё раз." };
  return (
    <main className="mx-auto max-w-xl px-5 py-20 text-center" role={retry ? "alert" : undefined}>
      <h1 className="text-3xl font-semibold">{kind === "unavailable" ? "Story unavailable" : "Couldn't open the story"}</h1>
      <p className="mt-3 text-muted-foreground">{t.en}</p>
      <p className="mt-2 text-muted-foreground" lang="ru">{t.ru}</p>
      {retry && (
        <div className="mt-8 flex justify-center">
          <Button size="lg" className="h-12 rounded-2xl px-6" onClick={retry} aria-label="Try again">
            <span className="block">Try again</span><span className="block text-xs font-normal" lang="ru">Попробовать снова</span>
          </Button>
        </div>
      )}
    </main>
  );
}

function SharedStoryReader({ token, fetchShared }: { token: string; fetchShared: FetchShared }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [imageProblem, setImageProblem] = useState(false);
  const live = useRef(true);
  const inflight = useRef<Promise<void> | null>(null);
  const tried = useRef(new Set<string>());
  const autoCount = useRef(0);
  const fetchRef = useRef(fetchShared);
  fetchRef.current = fetchShared;
  const stateRef = useRef(state);
  stateRef.current = state;

  /** Single-flight: concurrent callers share one request. "renew" keeps the story on screen on temporary errors. */
  const load = useCallback((mode: "initial" | "renew") => {
    if (inflight.current) return inflight.current;
    const apply = (r: SharedStoryResult | null) => {
      if (!live.current) return; // unmounted or token changed: stale response is dropped
      if (r?.status === "ok") { setState(toOk(r)); setImageProblem(false); }
      else if (r?.status === "unavailable") { setState({ kind: "unavailable" }); setImageProblem(false); }
      else if (mode === "initial" || stateRef.current.kind !== "ok") setState({ kind: "error" });
      else setImageProblem(true);
    };
    const p = fetchRef.current(token).then(apply, () => apply(null)).finally(() => { inflight.current = null; });
    inflight.current = p;
    return p;
  }, [token]);

  useEffect(() => {
    live.current = true;
    void load("initial");
    return () => { live.current = false; };
  }, [load]);

  // Back-forward cache restore: re-check authorization before continuing to show the story.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted && stateRef.current.kind === "ok") void load("renew"); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [load]);

  /** Automatic renewal: once per scene per expiry window, bounded per page view. */
  const requestRenew = useCallback((scene: number) => {
    const s = stateRef.current;
    if (s.kind !== "ok") return;
    const k = `${scene}:${s.expiresAt}`;
    if (tried.current.has(k)) return;
    if (autoCount.current >= MAX_AUTO_RENEWALS) { setImageProblem(true); return; }
    tried.current.add(k);
    autoCount.current += 1;
    void load("renew");
  }, [load]);

  const manualRetry = useCallback(() => {
    tried.current.clear();
    autoCount.current = 0;
    setImageProblem(false);
    void load("renew");
  }, [load]);

  if (state.kind === "loading") return (
    <p className="px-5 py-20 text-center text-muted-foreground" role="status">
      <span className="block">Opening story…</span><span className="mt-2 block" lang="ru">Открываем историю…</span>
    </p>
  );
  if (state.kind === "unavailable") return <Message kind="unavailable" />;
  if (state.kind === "error") {
    return <Message kind="error" retry={() => { tried.current.clear(); autoCount.current = 0; setState({ kind: "loading" }); void load("initial"); }} />;
  }

  const notice = imageProblem ? (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted p-3 text-sm" role="alert">
      <span><span className="block">Some pictures couldn’t load.</span><span className="block" lang="ru">Не удалось загрузить некоторые иллюстрации.</span></span>
      <Button size="sm" variant="outline" className="rounded-xl" onClick={manualRetry} aria-label="Try again">
        <span className="block">Try again</span><span className="block text-xs font-normal" lang="ru">Попробовать снова</span>
      </Button>
    </div>
  ) : null;

  return (
    <StoryReaderView
      story={state.story}
      contentLang={state.language}
      readOnly
      topSlot={notice}
      renderImage={(sceneId, illustration) => {
        const url = state.urls[sceneId];
        if (!url) return <SceneIllustration illustration={illustration} />;
        return (
          <SharedImage
            key={url}
            url={url}
            expiresAt={state.expiresAt}
            illustration={illustration}
            onNeedRenew={() => requestRenew(sceneId)}
          />
        );
      }}
    />
  );
}

function SharedImage({ url, expiresAt, illustration, onNeedRenew }: {
  url: string;
  expiresAt: number;
  illustration: ReaderStory["scenes"][number]["illustration"];
  onNeedRenew: () => void;
}) {
  const expired = Date.now() >= expiresAt - EXPIRY_SKEW_MS;
  const [failed, setFailed] = useState(false);
  const renew = useRef(onNeedRenew);
  renew.current = onNeedRenew;
  useEffect(() => { if (expired) renew.current(); }, [expired]);

  if (expired || failed) return <SceneIllustration illustration={illustration} />;
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl" role="img" aria-label={`Illustration: ${illustration.caption}`}>
      <img
        src={url}
        alt={illustration.caption}
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
        onError={() => { setFailed(true); renew.current(); }}
      />
    </div>
  );
}
