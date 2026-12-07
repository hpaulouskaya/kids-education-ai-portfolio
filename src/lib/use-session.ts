import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/** undefined = still loading. Session is managed by the auth provider; nothing custom is stored. */
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    const refresh = () => supabase.auth.getSession().then(({ data }) => setSession(data.session));
    void refresh();
    // Restored from the back-forward cache: the session may have changed while the page was frozen.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { setSession(undefined); void refresh(); } };
    window.addEventListener("pageshow", onShow);
    return () => { data.subscription.unsubscribe(); window.removeEventListener("pageshow", onShow); };
  }, []);
  return session;
}
