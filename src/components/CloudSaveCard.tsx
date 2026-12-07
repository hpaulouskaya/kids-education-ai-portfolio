import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import type { LocalPhase } from "@/lib/use-local-cloud-state";

/** Presentational save status. Checks, saving and deletion handling live in the Reader gate. */
export function CloudSaveCard({ signedIn, phase, onRetry }: { signedIn: boolean; phase: LocalPhase; onRetry: () => void }) {
  const box = "mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted p-3 text-sm";
  if (!signedIn) {
    return (
      <div className={box}>
        <span>Sign in to save this story to My Stories.</span>
        <Button asChild size="sm" variant="outline" className="rounded-xl"><Link to="/auth" search={{ redirect: "/story" }}>Sign in to save</Link></Button>
      </div>
    );
  }
  if (phase === "failed") {
    return (
      <div className={box} role="alert">
        <span>Couldn't save to My Stories. Your story is still here.</span>
        <Button size="sm" variant="outline" className="rounded-xl" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  const label = phase === "saved" ? "Saved to My Stories" : phase === "rechecking" ? "Checking My Stories…" : "Saving to My Stories…";
  return <div className={box} role="status">{label}</div>;
}
