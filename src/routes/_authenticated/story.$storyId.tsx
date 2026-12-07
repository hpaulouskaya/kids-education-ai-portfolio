import { createFileRoute } from "@tanstack/react-router";
import { CloudStoryGate } from "@/components/CloudStoryReader";
import { useSession } from "@/lib/use-session";

export const Route = createFileRoute("/_authenticated/story/$storyId")({
  head: () => ({
    meta: [
      { title: "Saved story — Stories for Growing Minds" },
      { name: "description", content: "Reopen a saved story and read it together." },
      { property: "og:title", content: "A saved story" },
      { property: "og:description", content: "Reopen a saved story and read it together." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CloudStoryPage,
});

function CloudStoryPage() {
  const { storyId } = Route.useParams();
  const session = useSession();
  const userId = session?.user.id ?? null;
  return <CloudStoryGate userId={userId} storyId={storyId} />;
}

