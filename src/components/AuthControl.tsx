import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CLEANUP_NOTE, SignOutDialog } from "@/components/SignOutDialog";
import { supabase } from "@/integrations/supabase/client";
import { invalidateWorkspace, localLang, observeIdentity, unsavedWork, type Unsaved } from "@/lib/local-lifecycle";
import { useSession } from "@/lib/use-session";

export function AuthControl() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [ask, setAsk] = useState<Unsaved | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<"en" | "ru" | null>(null);
  const inFlight = useRef(false);
  const identity = session === undefined ? undefined : (session?.user.id ?? null);
  // Every identity change this tab sees (also from another tab) invalidates work started before it.
  useEffect(() => { if (identity !== undefined) observeIdentity(identity); }, [identity]);
  if (session === undefined) return <div className="h-9" aria-hidden />;

  /** Access to local content is revoked first; picture removal and the network sign-out follow. */
  async function signOutNow() {
    const lang = localLang();
    const removed = invalidateWorkspace();
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      const { error } = await supabase.auth.signOut();
      if (error) await supabase.auth.signOut({ scope: "local" }); // offline: still end the session on this device
    } catch { /* local content is already inaccessible */ }
    setAsk(null);
    navigate({ to: "/", replace: true });
    if (!(await removed)) setNote(lang);
  }

  async function once(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try { await work(); } finally { inFlight.current = false; setBusy(false); }
  }
  const requestSignOut = () => once(async () => {
    setNote(null);
    const unsaved = await unsavedWork();
    if (unsaved) setAsk(unsaved); else await signOutNow();
  });

  return (
    <div className="mx-auto max-w-2xl px-5 pt-4">
      <div className="flex items-center justify-end gap-2">
        {session ? (
          <>
            <Button asChild variant="ghost" size="sm" className="rounded-xl"><Link to="/my-stories">My Stories</Link></Button>
            <Button variant="outline" size="sm" className="rounded-xl" disabled={busy} onClick={requestSignOut}>Sign out</Button>
          </>
        ) : (
          <Button asChild variant="outline" size="sm" className="rounded-xl">
            <Link to="/auth" search={{ redirect: location.href }}>Sign in</Link>
          </Button>
        )}
      </div>
      {note && (
        <div role="status" className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-muted p-3 text-sm">
          <span>{CLEANUP_NOTE[note]}</span>
          <Button variant="ghost" size="sm" className="shrink-0 rounded-xl" onClick={() => setNote(null)}>OK</Button>
        </div>
      )}
      <SignOutDialog open={!!ask} lang={ask?.lang ?? "en"} known={ask?.known ?? true} busy={busy}
        onCancel={() => setAsk(null)} onConfirm={() => once(signOutNow)} />
    </div>
  );
}
