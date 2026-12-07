import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set a new password — Stories for Growing Minds" },
      { name: "description", content: "Choose a new password for your parent account." },
      { property: "og:title", content: "Set a new password" },
      { property: "og:description", content: "Choose a new password for your parent account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError("This reset link may have expired. Please request a new one.");
    navigate({ to: "/", replace: true });
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-3xl font-semibold">Set a new password</h1>
      <form onSubmit={submit} className="mt-8 space-y-4 rounded-3xl bg-card p-6 shadow-soft">
        <input type="password" required minLength={8} autoComplete="new-password" aria-label="New password"
          className="w-full rounded-xl border border-input bg-card px-4 py-3 text-base" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="h-12 w-full rounded-2xl font-bold" disabled={busy}>Save password</Button>
      </form>
    </main>
  );
}
