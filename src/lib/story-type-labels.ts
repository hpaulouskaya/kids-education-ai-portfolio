/** User-facing names for internal story_type values (shared by the create form and My Stories). */
export const STORY_TYPE_LABELS: Record<string, string> = {
  social: "Feelings & Everyday Life",
  discover: "Explore & Discover",
};
export const storyTypeLabel = (t: string) => STORY_TYPE_LABELS[t] ?? STORY_TYPE_LABELS["social"]!;
