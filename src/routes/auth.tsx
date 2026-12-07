import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { safeRedirect } from "@/lib/safe-redirect";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>) => ({ redirect: safeRedirect(s['redirect']) }),
  head: () => ({
    meta: [
      { title: "Parent sign in — Stories for Growing Minds" },
      { name: "description", content: "Sign in or create a parent account to keep your stories." },
      { property: "og:title", content: "Parent sign in" },
      { property: "og:description", content: "Sign in or create a parent account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const fieldClass =
  "w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/20";

type Mode = "signin" | "signup" | "forgot";

function friendly(msg: string) {
  const m = msg.toLowerCase();
  if (m.includes("invalid login")) return "That email or password isn't right.";
  if (m.includes("not confirmed")) return "Please confirm your email first — check your inbox.";
  if (m.includes("already registered")) return "An account with this email already exists. Try signing in.";
  if (m.includes("password")) return msg;
  return "Something went wrong. Please try again.";
}

function AuthPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) return setError(friendly(error.message));
        navigate({ href: redirect, replace: true });
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
        if (error) return setError(friendly(error.message));
        if (data.session) return navigate({ href: redirect, replace: true });
        setNotice("Check your email to confirm your account, then sign in here.");
        setMode("signin");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) return setError(friendly(error.message));
        setNotice("If an account exists for this email, a reset link is on its way.");
      }
    } finally { setBusy(false); }
  }

  const title = mode === "signin" ? "Parent sign in" : mode === "signup" ? "Create a parent account" : "Reset your password";
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">For parents</p>
      <h1 className="mt-3 text-3xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your current story stays safe while you sign in.</p>
      <form onSubmit={submit} className="mt-8 space-y-4 rounded-3xl bg-card p-6 shadow-soft">
        <label className="block space-y-2"><span className="text-sm font-semibold">Email</span>
          <input type="email" required autoComplete="email" className={fieldClass} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {mode !== "forgot" && (
          <label className="block space-y-2"><span className="text-sm font-semibold">Password</span>
            <input type="password" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"}
              className={fieldClass} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        )}
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm">{notice}</p>}
        <Button type="submit" size="lg" className="h-12 w-full rounded-2xl font-bold" disabled={busy}>
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
        </Button>
      </form>
      <div className="mt-4 flex flex-col items-center gap-2 text-sm">
        {mode === "signin" && <>
          <button className="underline" onClick={() => setMode("signup")}>New here? Create an account</button>
          <button className="text-muted-foreground underline" onClick={() => setMode("forgot")}>Forgot password?</button>
        </>}
        {mode !== "signin" && <button className="underline" onClick={() => setMode("signin")}>Back to sign in</button>}
        <Link to="/" className="text-muted-foreground underline">Continue without signing in</Link>
      </div>
    </main>
  );
}
