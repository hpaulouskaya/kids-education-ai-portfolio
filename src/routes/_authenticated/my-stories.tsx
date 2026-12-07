import { createFileRoute } from "@tanstack/react-router";
import { MyStoriesGate } from "@/components/MyStoriesLibrary";
import { useSession } from "@/lib/use-session";

export const Route = createFileRoute("/_authenticated/my-stories")({
  head: () => ({
    meta: [
      { title: "My Stories — Stories for Growing Minds" },
      { name: "description", content: "Your saved stories library." },
      { property: "og:title", content: "My Stories" },
      { property: "og:description", content: "Your saved stories library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyStories,
});

function MyStories() {
  const session = useSession();
  return <MyStoriesGate userId={session?.user.id ?? null} />;
}
