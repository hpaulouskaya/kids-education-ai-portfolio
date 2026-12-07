import { cn } from "@/lib/utils";

export const EXAMPLE_NOTICE =
  "This is a sample AI-generated story. Create your own personalized story to explore a situation or learning goal that matters to your child.";

/** Marks the built-in example in Parent review and the Reader. */
export function ExampleStoryNotice({ className }: { className?: string }) {
  return <p role="note" className={cn("rounded-2xl bg-muted p-3 text-sm leading-relaxed text-foreground", className)}>{EXAMPLE_NOTICE}</p>;
}
