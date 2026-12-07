import type { StoryScene } from "@/data/mockStory";
import { cn } from "@/lib/utils";

const toneClass = {
  1: "bg-scene-1",
  2: "bg-scene-2",
  3: "bg-scene-3",
  4: "bg-scene-4",
} as const;

export function SceneIllustration({ illustration }: { illustration: StoryScene["illustration"] }) {
  return (
    <div
      className={cn(
        "relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-3xl",
        toneClass[illustration.tone],
      )}
      role="img"
      aria-label={`Illustration: ${illustration.caption}`}
    >
      <div className="absolute -left-10 -top-10 h-40 w-40 rounded-full bg-card/40" />
      <div className="absolute -bottom-12 -right-6 h-48 w-48 rounded-full bg-card/30" />
      <span className="relative text-7xl sm:text-8xl">{illustration.emoji}</span>
      <span className="relative mt-4 rounded-full bg-card/70 px-4 py-1 text-xs font-semibold text-muted-foreground">
        {illustration.caption}
      </span>
    </div>
  );
}
