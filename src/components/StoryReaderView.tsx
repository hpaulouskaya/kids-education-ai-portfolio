import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SceneLabels } from "@/components/SceneLabels";
import type { Story, StoryScene } from "@/data/mockStory";

/** What the Reader actually displays; Story satisfies it, and shared stories need no private fields such as childAge. */
export type ReaderStory = Pick<Story, "title" | "scenes" | "discussionQuestions">;
import { cn } from "@/lib/utils";

/** Pure Reader presentation. Data source, pictures and side effects come from the caller. */
export function StoryReaderView({ story, renderImage, topSlot, backLink, readOnly, contentLang }: {
  story: ReaderStory;
  renderImage: (sceneId: number, illustration: StoryScene["illustration"]) => ReactNode;
  topSlot?: ReactNode;
  /** Header link; defaults to "← New story" (local Reader). */
  backLink?: { to: "/" | "/my-stories"; label: string };
  /** Shared-link reading: no navigation into the app (no back link, no "Create Another Story"). */
  readOnly?: boolean;
  /** lang attribute for story content (title, scenes, questions); app chrome stays English. */
  contentLang?: "en" | "ru";
}) {
  const total = story.scenes.length + 1; // scenes + questions page
  const [step, setStep] = useState(0);
  const isQuestions = step === story.scenes.length;
  const scene = story.scenes[step];

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col px-5 py-8 sm:py-12">
      <header className={cn("flex items-center gap-4", readOnly ? "justify-end" : "justify-between")}>
        {!readOnly && (
          <Link to={backLink?.to ?? "/"} className="text-sm font-semibold text-muted-foreground hover:text-foreground">
            {backLink?.label ?? "← New story"}
          </Link>
        )}
        <span className="text-sm text-muted-foreground">
          {isQuestions ? "Let's talk" : `Scene ${step + 1} of ${story.scenes.length}`}
        </span>
      </header>
      {topSlot}

      <div className="mt-4 flex gap-1.5" aria-label="Progress">
        {Array.from({ length: total }).map((_, i) => (
          <div key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-border")} />
        ))}
      </div>

      <h1 className="mt-8 text-3xl font-semibold leading-tight sm:text-4xl" lang={contentLang}>{story.title}</h1>

      <section className="mt-6 flex-1 animate-in fade-in duration-500" key={step} lang={contentLang}>
        {isQuestions || !scene ? (
          <div className="rounded-3xl bg-card p-6 shadow-soft sm:p-8">
            <h2 className="text-2xl font-semibold" lang={contentLang && "en"}>Talk about it together</h2>
            <ol className="mt-6 space-y-4">
              {story.discussionQuestions.map((q, i) => (
                <li key={i} className="flex gap-4 rounded-2xl bg-muted p-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{i + 1}</span>
                  <p className="pt-1 leading-relaxed">{q}</p>
                </li>
              ))}
            </ol>
            {!readOnly && (
              <Button asChild size="lg" className="mt-8 h-14 w-full rounded-2xl text-base font-bold">
                <Link to="/">Create Another Story</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {renderImage(step + 1, scene.illustration)}
            <SceneLabels labels={scene.labels} />
            <p className="whitespace-pre-line text-lg leading-relaxed sm:text-xl">{scene.text}</p>
          </div>
        )}
      </section>

      <nav className="mt-10 flex gap-3">
        <Button variant="outline" size="lg" className="h-12 flex-1 rounded-2xl" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          Previous
        </Button>
        <Button size="lg" className="h-12 flex-1 rounded-2xl" disabled={step === total - 1} onClick={() => setStep((s) => s + 1)}>
          {step === story.scenes.length - 1 ? "Questions" : "Next"}
        </Button>
      </nav>
    </main>
  );
}
