/** Educational label chips under a scene picture. Renders nothing when a scene has no labels. */
export function SceneLabels({ labels }: { labels?: string[] | undefined }) {
  if (!labels?.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Educational labels">
      {labels.map((l) => (
        <li key={l} className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold tracking-wide text-primary">{l}</li>
      ))}
    </ul>
  );
}
