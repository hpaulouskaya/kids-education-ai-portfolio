import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { SIGN_IN_LABEL, type AiAccessCode } from "@/lib/ai-access";

/**
 * Message line for generation. Needing to sign in is a normal step, so it is a calm informational
 * note with a button (returning to `redirect`); limits and failures keep the red error look.
 */
export function AiAccessNotice({ message, code, redirect, lang, className = "" }: {
  message: string; code: AiAccessCode | null; redirect: string; lang?: string | undefined; className?: string;
}) {
  if (code === "auth_required") {
    return (
      <div role="status" data-kind="info" className={`space-y-3 rounded-xl border border-border bg-accent p-4 text-sm text-accent-foreground ${className}`}>
        <p>{message}</p>
        <Button asChild size="sm" className="rounded-xl">
          <Link to="/auth" search={{ redirect }}>{SIGN_IN_LABEL[lang === "ru" ? "ru" : "en"]}</Link>
        </Button>
      </div>
    );
  }
  return (
    <div role="alert" data-kind="error" className={`rounded-xl bg-destructive/10 p-3 text-sm text-destructive ${className}`}>
      <p>{message}</p>
    </div>
  );
}
