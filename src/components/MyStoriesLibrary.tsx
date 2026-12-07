import { Link } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { DeleteStoryDialog } from "@/components/DeleteStoryDialog";
import { Button } from "@/components/ui/button";
import { deleteStory, finishDeletion, listOrphanedDeletions, type DeleteOutcome } from "@/lib/cloud-delete";
import { downloadSceneImage } from "@/lib/cloud-read";
import { LIBRARY_LIMIT, listSavedStories, type LibraryItem, type LibraryResult } from "@/lib/cloud-library";
import { storyTypeLabel } from "@/lib/story-type-labels";

// Read-only. Keyed by account so a different parent never sees the previous one's list or covers.
export function MyStoriesGate({ userId }: { userId: string | null }) {
  if (!userId) return null;
  return <MyStoriesLibrary key={userId} userId={userId} />;
}

const LANG: Record<string, string> = { en: "English", ru: "Русский" };
const fmtDate = (iso: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso));

function MyStoriesLibrary({ userId }: { userId: string }) {
  const [res, setRes] = useState<LibraryResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string[]>([]);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [pendingFailed, setPendingFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<LibraryItem | null>(null);
  const live = useRef(true);
  const running = useRef(false); // single-flight: one recovery at a time
  // Symmetric so React StrictMode's simulated unmount/remount leaves it true.
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const finishAll = useCallback(async (ids: string[]) => {
    if (!ids.length || running.current) return;
    running.current = true;
    setPendingBusy(true); setPendingFailed(false);
    const done: string[] = [];
    const left: string[] = [];
    try {
      for (const id of ids) {
        let r: "deleted" | "pending" = "pending";
        try { r = await finishDeletion(id, userId); } catch { r = "pending"; }
        (r === "deleted" ? done : left).push(id);
      }
    } finally {
      running.current = false;
      if (live.current) {
        if (done.length) setHidden((h) => { const n = new Set(h); done.forEach((d) => n.add(d)); return n; });
        setPending((p) => p.filter((x) => !done.includes(x)));
        setPendingBusy(false);
        setPendingFailed(left.length > 0);
        if (done.length && !left.length) setNotice(done.length === 1 ? "Story deleted." : `${done.length} stories deleted.`);
      }
    }
  }, [userId]);

  useEffect(() => {
    let on = true;
    setRes(null);
    listSavedStories().then((r) => {
      if (!on) return;
      setRes(r);
      if (r.kind === "ok") { setPending(r.pendingIds); void finishAll(r.pendingIds); } // one automatic attempt per load
    });
    // Late picture files of finished deletions: remove them quietly (database confirms).
    listOrphanedDeletions().then((ids) => { if (on) for (const id of ids) void finishDeletion(id, userId); });
    return () => { on = false; };
  }, [attempt, finishAll, userId]);

  const onDone = (id: string) => (o: DeleteOutcome) => {
    setTarget(null);
    setHidden((h) => new Set(h).add(id));
    if (o === "deleted") setNotice("Story deleted.");
    else { setPending((p) => (p.includes(id) ? p : [...p, id])); setPendingFailed(true); setNotice(null); }
  };
  const visible = res?.kind === "ok" ? res.items.filter((s) => !hidden.has(s.id)) : [];

  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h1 className="min-w-0 truncate text-3xl font-semibold">My Stories</h1>
        <Button asChild size="sm" className="shrink-0 rounded-xl"><Link to="/">New story</Link></Button>
      </div>

      {!res && (
        <div role="status" aria-label="Loading stories" className="mt-8 grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-64 animate-pulse rounded-3xl bg-muted" />)}
        </div>
      )}

      {res?.kind === "error" && (
        <div role="alert" className="mt-10 rounded-3xl bg-card p-8 text-center shadow-soft">
          <p className="font-semibold">Couldn't load your stories.</p>
          <p className="mt-2 text-muted-foreground">Please check your connection and try again.</p>
          <Button className="mt-6 rounded-2xl" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
        </div>
      )}

      {notice && <p role="status" className="mt-6 rounded-2xl bg-muted p-4 text-center text-sm">{notice}</p>}
      {res?.kind === "ok" && pending.length > 0 && (
        <div role="status" className="mt-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted p-4 text-sm">
          <span className="min-w-0">
            {pendingBusy ? "Finishing deletion…"
              : pendingFailed ? `Couldn't finish deleting ${pending.length === 1 ? "1 story" : `${pending.length} stories`}. It stays hidden.`
              : `${pending.length === 1 ? "1 story is" : `${pending.length} stories are`} still being deleted.`}
          </span>
          <Button size="sm" variant="outline" className="min-h-11 shrink-0 rounded-xl" disabled={pendingBusy} onClick={() => finishAll(pending)}>
            {pendingFailed ? "Try again" : "Finish deleting"}
          </Button>
        </div>
      )}

      {res?.kind === "ok" && visible.length === 0 && (
        <div className="mt-10 rounded-3xl bg-card p-8 text-center shadow-soft">
          <p className="font-semibold">No saved stories yet</p>
          <p className="mt-2 text-muted-foreground">Approve a story while signed in and it will appear here.</p>
          <Button asChild size="lg" className="mt-6 h-12 rounded-2xl px-8 font-bold"><Link to="/">Create a story</Link></Button>
        </div>
      )}

      {res?.kind === "ok" && visible.length > 0 && (
        <>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            {visible.map((s) => <li key={s.id}><StoryCard userId={userId} item={s} onDelete={() => { setNotice(null); setTarget(s); }} /></li>)}
          </ul>
          {res.hasMore && (
            <p role="note" className="mt-6 rounded-2xl bg-muted p-4 text-center text-sm text-muted-foreground">
              Showing your {LIBRARY_LIMIT} most recent stories. Older stories are still saved but not listed here yet.
            </p>
          )}
        </>
      )}
      {target && (
        <DeleteStoryDialog key={target.id} open title={target.title} savedLabel={`Saved ${fmtDate(target.savedAt)}`}
          onOpenChange={(o) => { if (!o) setTarget(null); }}
          onConfirm={() => deleteStory(target.id, userId)} onDone={onDone(target.id)} />
      )}
    </main>
  );
}

function StoryCard({ userId, item, onDelete }: { userId: string; item: LibraryItem; onDelete: () => void }) {
  return (
    <div className="overflow-hidden rounded-3xl bg-card shadow-soft">
    <Link to="/story/$storyId" params={{ storyId: item.id }}
      className="block transition hover:opacity-95 focus-visible:ring-3 focus-visible:ring-ring">
      <Cover userId={userId} item={item} />
      <div className="space-y-1 p-4">
        <h2 className="line-clamp-2 text-lg font-semibold leading-snug">{item.title || "Untitled story"}</h2>
        <p className="text-sm font-medium text-primary">{storyTypeLabel(item.storyType)}</p>
        <p className="text-sm text-muted-foreground">
          {LANG[item.language] ?? item.language} · Age {item.childAge} · Saved {fmtDate(item.savedAt)}
        </p>
      </div>
    </Link>
      <div className="flex justify-end px-4 pb-4">
        <Button variant="ghost" size="sm" className="min-h-11 rounded-xl text-destructive" aria-label={`Delete “${item.title || "Untitled story"}”`} onClick={onDelete}>
          Delete
        </Button>
      </div>
    </div>
  );
}

/** One download attempt per card per load; no retries; URL revoked on unmount; late responses discarded. */
function Cover({ userId, item }: { userId: string; item: LibraryItem }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (item.imageCount <= 0) return;
    let live = true;
    let created: string | null = null;
    downloadSceneImage(userId, item.id, 1)
      .then((blob) => {
        const u = URL.createObjectURL(blob);
        if (!live) return URL.revokeObjectURL(u);
        created = u;
        setUrl(u);
      })
      .catch(() => {});
    return () => { live = false; if (created) URL.revokeObjectURL(created); };
  }, [userId, item.id, item.imageCount]);

  return (
    <div className="aspect-[4/3] w-full bg-muted">
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <div data-testid="cover-fallback" className="flex h-full w-full items-center justify-center text-muted-foreground">
          <BookOpen className="h-12 w-12" aria-hidden />
        </div>
      )}
    </div>
  );
}
