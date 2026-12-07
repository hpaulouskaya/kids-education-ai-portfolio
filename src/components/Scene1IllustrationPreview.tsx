import type { Story } from "@/data/mockStory";
import type { IllustrationInput, IllustrationResult } from "@/lib/illustration-schema";
import { SceneIllustrationPreview } from "./SceneIllustrationPreview";

type Generate = (args: { data: IllustrationInput }) => Promise<IllustrationResult>;

/** Scene 1 shortcut kept for existing callers and tests. */
export function Scene1IllustrationPreview({ story, draftId, generate }: { story: Story; draftId: string | null; generate: Generate }) {
  return <SceneIllustrationPreview story={story} draftId={draftId} generate={generate} sceneIndex={0} />;
}
