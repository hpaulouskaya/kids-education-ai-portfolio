import { useRef, useState } from "react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { DeleteOutcome } from "@/lib/cloud-delete";

type Props = {
  title: string; savedLabel: string; open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: () => Promise<DeleteOutcome>;
  onDone: (o: DeleteOutcome) => void;
};

export function DeleteStoryDialog({ title, savedLabel, open, onOpenChange, onConfirm, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<DeleteOutcome | null>(null);
  const inFlight = useRef(false);

  async function run() {
    if (inFlight.current) return; // no double submits
    inFlight.current = true; setBusy(true); setFailed(null);
    const r = await onConfirm();
    inFlight.current = false; setBusy(false);
    if (r === "deleted") onDone(r);
    else { setFailed(r); if (r === "pending") onDone(r); }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!busy) { setFailed(null); onOpenChange(o); } }}>
      <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this story?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="block font-semibold text-foreground">“{title || "Untitled story"}”</span>
            <span className="block">{savedLabel}</span>
            <span className="mt-2 block">This permanently removes the story and its pictures from My Stories on all devices. This can't be undone.</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed && (
          <p role="alert" className="rounded-xl bg-muted p-3 text-sm">
            {failed === "pending"
              ? "Couldn't finish deleting. The story is hidden and will finish deleting when you try again."
              : "Couldn't delete the story. Nothing was changed. Please try again."}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="min-h-11 rounded-xl" autoFocus>Cancel</AlertDialogCancel>
          <Button variant="destructive" className="min-h-11 rounded-xl" disabled={busy} onClick={run}>
            {busy ? "Deleting…" : failed ? "Try again" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
