import { STORY_TYPE_LABELS } from "@/lib/story-type-labels";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { goldenExampleStory } from "@/data/goldenExampleStory";
import { PrivacySafetyNotice } from "@/components/PrivacySafetyNotice";
import { ExampleReplaceDialog } from "@/components/ExampleReplaceDialog";
import { exampleReplacesUnsaved, localLang } from "@/lib/local-lifecycle";
import { ANON, storyStore } from "@/lib/story-store";
import { useLocalWorkspace } from "@/lib/use-local-owner";
import { LocalHiddenNotice } from "@/components/LocalHiddenNotice";
import { useGenerateStory } from "@/lib/use-generate-story";
import { AiAccessNotice } from "@/components/AiAccessNotice";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Stories for Growing Minds — Kids Education AI" },
      { name: "description", content: "Turn everyday challenges into meaningful, personalized stories for your child (ages 5–8)." },
      { property: "og:title", content: "Stories for Growing Minds" },
      { property: "og:description", content: "Turn everyday challenges into meaningful stories for your child." },
    ],
  }),
  component: CreateStory,
});

const fieldClass =
  "w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/20";

const TYPES = [
  { value: "social", title: STORY_TYPE_LABELS["social"]!, description: "Help your child explore emotions, friendships, and everyday challenges." },
  { value: "discover", title: STORY_TYPE_LABELS["discover"]!, description: "Help your child understand the world through an imaginative adventure." },
] as const;

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-2">
      <span className="text-sm font-semibold">
        {label} {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function CreateStory() {
  const navigate = useNavigate();
  const [age, setAge] = useState("6");
  const [language, setLanguage] = useState("en");
  const [situation, setSituation] = useState("");
  const [goal, setGoal] = useState("");
  const [storyType, setStoryType] = useState<"social" | "discover">("social");
  const { run, loading, error, code, lang } = useGenerateStory();
  const ws = useLocalWorkspace();
  const [exampleAsk, setExampleAsk] = useState<"en" | "ru" | null>(null);
  const [exampleBusy, setExampleBusy] = useState(false);

  // Same replacement path as a newly generated story: new draft id, fresh approval; another owner's workspace is discarded first.
  function openExample() {
    setExampleAsk(null);
    storyStore.setDraft(goldenExampleStory, ws.identity ?? ANON, "example");
    navigate({ to: "/review" });
  }
  async function requestExample() {
    if (exampleBusy || ws.identity === undefined) return;
    setExampleBusy(true);
    try {
      if (await exampleReplacesUnsaved(ws.identity)) setExampleAsk(ws.access === "visible" ? localLang() : "en");
      else openExample();
    } finally { setExampleBusy(false); }
  }

  // Saved answers are read only once the session is known and they belong to it; a discarded workspace empties the form.
  const seenEpoch = useRef(ws.epoch);
  useEffect(() => {
    const saved = ws.access === "visible" ? storyStore.getInputs() : null;
    const changed = seenEpoch.current !== ws.epoch;
    seenEpoch.current = ws.epoch;
    if (!saved && !changed && ws.access !== "hidden") return; // nothing kept: leave what the parent is typing
    setAge(String(saved?.age ?? 6));
    setLanguage(saved?.language ?? "en");
    setSituation(saved?.situation ?? "");
    setGoal(saved?.goal ?? "");
    setStoryType(saved?.storyType === "discover" ? "discover" : "social");
  }, [ws.access, ws.epoch]);

  return (
    <main className="mx-auto min-h-screen max-w-xl px-5 py-12 sm:py-20">
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-primary">Kids Education AI</p>
      <h1 className="text-4xl font-semibold leading-tight sm:text-5xl">Stories for Growing Minds</h1>
      <p className="mt-4 text-lg text-muted-foreground">
        Turn everyday challenges into meaningful stories for your child.
      </p>
      {ws.access === "hidden" && <LocalHiddenNotice redirect="/" compact />}

      <form
        className="mt-10 space-y-6 rounded-3xl bg-card p-6 shadow-soft sm:p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run({
            age: Number(age),
            language: language === "ru" ? "ru" : "en",
            situation: situation.trim(),
            goal: goal.trim(),
            storyType,
          });
          if (ok) navigate({ to: "/review" });
        }}
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Story type</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {TYPES.map((t) => (
              <button key={t.value} type="button" aria-pressed={storyType === t.value} onClick={() => setStoryType(t.value)}
                className={`rounded-2xl border p-4 text-left transition ${storyType === t.value ? "border-primary bg-primary/10 ring-2 ring-primary/20" : "border-input bg-card hover:border-ring"}`}>
                <span className="block font-semibold">{t.title}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{t.description}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Child's age">
            <select className={fieldClass} value={age} onChange={(e) => setAge(e.target.value)}>
              {[5, 6, 7, 8].map((a) => (
                <option key={a} value={a}>{a} years</option>
              ))}
            </select>
          </Field>
          <Field label="Language">
            <select className={fieldClass} value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </Field>
        </div>
        <Field label={storyType === "discover" ? "Topic or Question" : "Situation"} hint="(please avoid real names)">
          <textarea
            required
            rows={5}
            maxLength={1000}
            className={`${fieldClass} resize-none`}
            placeholder={storyType === "discover"
              ? "What would your child like to understand? For example, why does it rain?"
              : "What happened, or what would you like your child to explore?"}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
          />
        </Field>
        <Field label="Learning goal" hint="(optional)">
          <input
            maxLength={300}
            className={fieldClass}
            placeholder="What would you like your child to learn?"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </Field>
        {error && <AiAccessNotice message={error} code={code} lang={lang} redirect="/" />}
        <PrivacySafetyNotice lang={language} />
        <Button type="submit" size="lg" disabled={loading} className="h-14 w-full rounded-2xl text-base font-bold">
          {loading ? "Writing your story… (up to a minute)" : "Create My Story"}
        </Button>
      </form>
      {/* Built-in example: fixed content, no sign-in, no AI call. Asks first when it would replace unsaved generated work. */}
      <p className="mt-6 text-center">
        <button type="button" disabled={loading || exampleBusy || ws.access === "loading"} className="min-h-11 text-sm font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground"
          onClick={requestExample}>
          Explore an Example Story
        </button>
      </p>
      <ExampleReplaceDialog open={exampleAsk !== null} lang={exampleAsk ?? "en"} onCancel={() => setExampleAsk(null)} onConfirm={openExample} />
    </main>
  );
}
