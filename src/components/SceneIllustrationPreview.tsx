import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Story } from "@/data/mockStory";
import type { Character, IllustrationInput, IllustrationResult } from "@/lib/illustration-schema";
import { aiAccessMessage, isAuthRejection, type AiAccessCode } from "@/lib/ai-access";
import { AiAccessNotice } from "@/components/AiAccessNotice";
import { blobToJpegDataUrl, dataUrlToBlob, loadIllustration, saveIllustration } from "@/lib/illustration-store";
import { currentAccount, takeTicket, ticketValid } from "@/lib/local-lifecycle";
import { ANON, storyStore } from "@/lib/story-store";

type Generate = (args: { data: IllustrationInput }) => Promise<IllustrationResult>;

const NOT_SAVED = "This illustration couldn't be saved in this browser and may disappear after a refresh.";
const STALE = "Scene 1 was redrawn after this picture. You may want to draw this scene again.";
const NEED_SCENE1 = "Draw scene 1 first.";

type Props = {
  story: Story;
  draftId: string | null;
  generate: Generate;
  /** 0–5; scenes 2–6 use scene 1 as their reference. */
  sceneIndex: number;
  /** Bumped when scene 1 is (re)drawn, so scenes 2–6 re-check their reference. */
  scene1Version?: number;
  onGenerated?: () => void;
};

export function SceneIllustrationPreview({ story, draftId, generate, sceneIndex, scene1Version = 0, onGenerated }: Props) {
  const sceneId = sceneIndex + 1;
  // The picture is tagged with the draft it belongs to, so a previous draft's picture is never rendered.
  const [shown, setShown] = useState<{ src: string; draftId: string | null } | null>(null);
  const image = shown && shown.draftId === draftId ? shown.src : null;
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<AiAccessCode | null>(null);
  const lang = story.language;
  const deny = (c: AiAccessCode) => { setCode(c); setError(aiAccessMessage("illustration", c, lang)); };
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const [scene1Ready, setScene1Ready] = useState(false);
  const objectUrl = useRef<string | null>(null);
  const currentDraft = useRef(draftId);
  currentDraft.current = draftId;
  const isRef = sceneIndex > 0;

  function clear() {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
    setShown(null);
  }
  function show(src: string, forDraft: string | null) {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = src.startsWith("blob:") ? src : null;
    setShown({ src, draftId: forDraft });
  }

  // Restore the saved illustration for this draft (if any); scene 2 also checks its scene 1 reference.
  useEffect(() => {
    let alive = true;
    clear(); setError(null); setScene1Ready(false); setNotice(null); setMs(null);
    if (!draftId) return;
    const owner = storyStore.getOwner() ?? ANON; // pictures are readable only by the workspace owner
    (async () => {
      try {
        const [own, ref] = await Promise.all([
          loadIllustration(draftId, sceneId, owner),
          isRef ? loadIllustration(draftId, 1, owner) : Promise.resolve(null),
        ]);
        if (!alive) return;
        if (isRef) setScene1Ready(!!ref);
        if (own) {
          show(URL.createObjectURL(own.blob), draftId);
          if (isRef && ref && own.meta?.refCreatedAt != null && ref.createdAt > own.meta.refCreatedAt) setNotice(STALE);
        }
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, sceneId, isRef, scene1Version]);

  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);

  async function run() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setCode(null);
    const runDraft = draftId;
    const stillHere = () => currentDraft.current === runDraft;
    try {
      // Ticket first: identity, workspace owner and draft at the moment drawing was requested.
      const account = await currentAccount();
      const ticket = takeTicket(account);
      const owner = ticket.owner ?? ANON;
      if (account.signedIn && owner !== ANON && owner !== account.id) return; // not this account's workspace
      const valid = async () => stillHere() && (await ticketValid(ticket));
      const scene = story.scenes[sceneIndex]!;
      const data: IllustrationInput = {
        title: story.title,
        childAge: story.childAge,
        scenes: story.scenes.map((s) => s.text),
        caption: scene.illustration.caption,
        tone: scene.illustration.tone,
        sceneIndex,
      };
      let refCreatedAt: number | undefined;
      if (isRef) {
        if (!draftId) { setError(NEED_SCENE1); return; }
        const ref = await loadIllustration(draftId, 1, owner).catch(() => null);
        if (!ref) { setError(NEED_SCENE1); return; }
        data.referenceImage = await blobToJpegDataUrl(ref.blob);
        const chars = ref.meta?.characters;
        if (Array.isArray(chars) && chars.length) data.characters = chars as Character[];
        refCreatedAt = ref.createdAt;
        // Composition memory: previous scene's saved staging, only if that picture is still current.
        const prev = sceneId === 2 ? ref : await loadIllustration(draftId, sceneId - 1, owner).catch(() => null);
        const fresh = sceneId === 2 || (prev?.meta?.refCreatedAt != null && prev.meta.refCreatedAt >= ref.createdAt);
        const pd = prev?.meta?.direction;
        if (fresh && typeof pd === "string" && pd.trim()) data.previousDirection = pd.slice(0, 2000);
      }
      // Existing pictures stay; nothing is called without a session.
      if (!account.signedIn) { deny("auth_required"); return; }
      if (!(await valid())) return; // changed while preparing the reference: send nothing
      const res = await generate({ data });
      // Draft, workspace or identity changed while drawing: never store, show or reuse the result.
      if (!(await valid())) return;
      if (!res.ok) { if (res.code) deny(res.code); else setError(res.error); return; }
      setMs(res.ms);
      let saved = false;
      if (draftId) {
        try {
          const blob = await dataUrlToBlob(res.image);
          await saveIllustration(draftId, sceneId, blob, Date.now(), {
            characters: res.characters,
            ...(res.direction ? { direction: res.direction } : {}),
            ...(refCreatedAt != null ? { refCreatedAt } : {}),
          }, owner);
          if (!(await valid())) return;
          show(URL.createObjectURL(blob), runDraft);
          saved = true;
        } catch { /* fall back to memory */ }
      }
      if (!saved) show(res.image, runDraft);
      setNotice(saved ? null : NOT_SAVED);
      onGenerated?.();
    } catch (e) {
      if (!stillHere()) return;
      if (isAuthRejection(e)) { deny("auth_required"); return; }
      setError("Couldn't reach the illustration service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const blocked = isRef && !scene1Ready && !image;
  const label = loading
    ? "Drawing…"
    : image
      ? "Try another illustration"
      : error
        ? "Try again"
        : `Preview scene ${sceneId} illustration`;

  return (
    <div className="mt-4 space-y-3 pl-10">
      {image && (
        <div className="relative">
          <img src={image} alt={`Illustration for scene ${sceneId}: ${story.scenes[sceneIndex]?.illustration.caption}`}
            className="aspect-[3/2] w-full rounded-2xl object-cover" />
          {loading && (
            <span className="absolute right-3 top-3 rounded-full bg-card/90 px-3 py-1 text-xs font-semibold text-muted-foreground shadow-soft">
              Drawing a new one…
            </span>
          )}
        </div>
      )}
      {loading && !image && (
        <div className="flex aspect-[3/2] w-full animate-pulse items-center justify-center rounded-2xl bg-muted text-sm text-muted-foreground">
          Drawing scene {sceneId}… this can take up to a minute
        </div>
      )}
      {error && <AiAccessNotice message={error} code={code} lang={lang} redirect="/review" />}
      {notice && <p role="status" className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">{notice}</p>}
      {blocked && <p className="text-xs text-muted-foreground">{NEED_SCENE1}</p>}
      <Button variant="secondary" size="sm" className="rounded-xl" disabled={loading || blocked} onClick={run}>
        {label}
      </Button>
      {ms !== null && <p className="text-xs text-muted-foreground">Generated in {(ms / 1000).toFixed(1)} s</p>}
    </div>
  );
}
