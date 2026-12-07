import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { SIGN_IN_LABEL } from "@/lib/ai-access";

/** Shown instead of browser-kept content that belongs to an account while nobody is signed in (for example after the session expired). */
export function LocalHiddenNotice({ redirect, compact = false }: { redirect: string; compact?: boolean }) {
  const body = (
    <>
      <p>Sign in again to continue with your story.</p>
      <p lang="ru">Войдите снова, чтобы продолжить работу с историей.</p>
      <Button asChild size="sm" className="mt-3 rounded-xl">
        <Link to="/auth" search={{ redirect }}>{SIGN_IN_LABEL.en} · {SIGN_IN_LABEL.ru}</Link>
      </Button>
    </>
  );
  if (compact) return <div role="status" className="mt-6 rounded-xl border border-border bg-accent p-4 text-sm text-accent-foreground">{body}</div>;
  return <main role="status" className="mx-auto max-w-xl px-5 py-20 text-center text-muted-foreground">{body}</main>;
}
