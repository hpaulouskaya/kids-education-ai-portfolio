import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback } from "react";
import { SharedStoryGate } from "@/components/SharedStoryReader";
import { getSharedStory } from "@/lib/share.functions";

// Public, read-only shared-story page. Outside /_authenticated on purpose: no sign-in, no redirect.
// No loader: the token is resolved only in the browser through getSharedStory, so SSR never fetches story content.
export const Route = createFileRoute("/s/$token")({
  headers: () => ({
    "Cache-Control": "no-store, private",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  }),
  head: () => ({
    meta: [
      { title: "A shared story — Stories for Growing Minds" },
      { name: "description", content: "A story shared with you to read together." },
      { property: "og:title", content: "A shared story" },
      { property: "og:description", content: "A story shared with you to read together." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SharedStoryPage,
});

function SharedStoryPage() {
  const { token } = Route.useParams();
  const get = useServerFn(getSharedStory);
  const fetchShared = useCallback((t: string) => get({ data: { token: t } }), [get]);
  return <SharedStoryGate token={token} fetchShared={fetchShared} />;
}
