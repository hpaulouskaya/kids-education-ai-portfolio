/** Only same-site paths are allowed as a post-sign-in destination. */
export function safeRedirect(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith("/auth") || value.startsWith("/reset-password")) return "/";
  return value;
}
