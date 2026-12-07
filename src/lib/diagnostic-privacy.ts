/** Diagnostics only: never use redacted values for authorization or application state. */
export function redactShareSecrets(text: string): string {
  // Redact paths even when malformed; valid standalone bearer tokens have 43 base64url characters.
  return text
    .replace(/\/s\/[^\s/?#"'<>()[\]{}\\]+/g, "/s/[redacted]")
    .replace(/%2fs%2f[^\s&?#"'<>]+/gi, "%2Fs%2F[redacted]")
    .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, "[redacted-share-token]");
}

/** Copy before reporting: never pass raw errors, toJSON methods or cycles to a diagnostic sink. */
export function sanitizeDiagnostic(value: unknown): unknown {
  const seen = new WeakSet<object>();
  function copy(input: unknown, depth: number): unknown {
    if (typeof input === "string") return redactShareSecrets(input);
    if (input === null || input === undefined || typeof input === "number" || typeof input === "boolean") return input;
    if (typeof input === "bigint") return String(input);
    if (typeof input !== "object") return `[${typeof input}]`;
    if (depth >= 8) return "[diagnostic depth limit]";
    if (seen.has(input)) return "[circular]";
    seen.add(input);
    if (input instanceof Response) {
      return { name: "Response", status: input.status, statusText: redactShareSecrets(input.statusText), url: redactShareSecrets(input.url) };
    }
    if (input instanceof Date) return Number.isFinite(input.getTime()) ? input.toISOString() : "Invalid Date";
    if (Array.isArray(input)) return input.map(item => copy(item, depth + 1));
    const output: Record<string, unknown> = Object.create(null);
    // Error message/stack/cause are usually non-enumerable. Keep these and useful enumerable diagnostics.
    for (const key of Object.getOwnPropertyNames(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || (!descriptor.enumerable && !(input instanceof Error && ["name", "message", "stack", "cause", "errors"].includes(key)))) continue;
      // V8 exposes Error.stack as a lazy accessor. Read only this diagnostic field,
      // then sanitize its result; arbitrary context/custom getters remain omitted.
      let item: unknown = "[accessor omitted]";
      if ("value" in descriptor) item = descriptor.value;
      else if (input instanceof Error && key === "stack") {
        try { item = input.stack; } catch { item = "[unreadable stack]"; }
      }
      output[redactShareSecrets(key)] = copy(item, depth + 1);
    }
    if (input instanceof Error) {
      const error = new Error(typeof output['message'] === "string" ? output['message'] : "Error");
      error.name = redactShareSecrets(input.name);
      if (typeof output['stack'] === "string") error.stack = output['stack'];
      for (const [key, item] of Object.entries(output)) {
        Object.defineProperty(error, key, { value: item, enumerable: !["message", "stack", "cause"].includes(key), configurable: true, writable: true });
      }
      return error;
    }
    return output;
  }
  try { return copy(value, 0); } catch { return "[unreadable diagnostic]"; }
}