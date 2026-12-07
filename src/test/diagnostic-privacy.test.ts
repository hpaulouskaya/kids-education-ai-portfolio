import { afterEach, describe, expect, it, vi } from "vitest";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { sanitizeDiagnostic } from "@/lib/diagnostic-privacy";

const TOKEN = "SyntheticShareToken_0123456789abcdefghijklm";
const OTHER = "Z".repeat(43);
function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item instanceof Error
    ? { ...item, name: item.name, message: item.message, stack: item.stack, cause: item.cause }
    : item);
}
function sinks() {
  const capture = vi.fn(), runtime = vi.fn();
  window.__lovableEvents = { captureException: capture };
  window.__lovableReportRuntimeError = runtime;
  return { capture, runtime, payload: () => serialize([capture.mock.calls, runtime.mock.calls]) };
}
afterEach(() => { delete window.__lovableEvents; delete window.__lovableReportRuntimeError; window.history.replaceState(null, "", "/"); vi.restoreAllMocks(); });

describe("outgoing diagnostic payload privacy", () => {
  it.each([
    ["full URL", `https://example.test/s/${OTHER}?scene=2`],
    ["relative path", `/s/${OTHER}`],
    ["standalone token", `share token: ${OTHER}`],
    ["URL-encoded path", `https%3A%2F%2Fexample.test%2Fs%2F${OTHER}`],
  ])("redacts %s before both reporting callbacks", (_label, text) => {
    const s = sinks(); const error = new Error(`Load failed: ${text}`);
    error.stack = `TypeError: ${text}\n at reader (https://example.test/app.js:27:4)`;
    reportLovableError(error, { details: { url: text }, [text]: text });
    expect(s.capture).toHaveBeenCalledTimes(1); expect(s.runtime).toHaveBeenCalledTimes(1);
    expect(s.payload()).not.toContain(OTHER);
    expect(s.payload()).toContain("app.js:27:4");
    expect(s.payload()).toContain("Load failed");
    expect(error.message).toContain(OTHER); // never mutate caller's error
  });

  it("redacts route, cause, custom error fields and nested context, including context route override", () => {
    expect(TOKEN).toHaveLength(43);
    const s = sinks(); window.history.replaceState(null, "", `/s/${TOKEN}`);
    const error = Object.assign(new Error(`Failed ${TOKEN}`, { cause: new Error(`/s/${OTHER}`) }), { details: { token: OTHER }, status: 503 });
    reportLovableError(error, { route: `https://example.test/s/${OTHER}`, list: [TOKEN, { [`/s/${OTHER}`]: OTHER }], status: 503 });
    expect(s.payload()).not.toContain(TOKEN); expect(s.payload()).not.toContain(OTHER);
    expect(s.payload()).toContain("503"); expect(s.payload()).toContain("cause");
    expect(s.capture.mock.calls[0]?.[0]).not.toBe(error);
    expect(s.runtime.mock.calls[0]?.[0].filename).toBe("/s/[redacted]");
  });

  it("redacts Response URLs before actual reporting callbacks", () => {
    const s = sinks(); const response = new Response(null, { status: 502 });
    Object.defineProperty(response, "url", { value: `https://example.test/s/${OTHER}` });
    reportLovableError(response);
    expect(s.payload()).not.toContain(OTHER); expect(s.payload()).toContain("502");
    expect(s.payload()).toContain("example.test/s/[redacted]");
  });

  it("redacts plain thrown objects and strings rather than sending the original", () => {
    const s = sinks(); reportLovableError({ message: `Error ${OTHER}`, details: { token: OTHER }, code: "08006" });
    reportLovableError(`Error /s/${OTHER}`);
    expect(s.payload()).not.toContain(OTHER); expect(s.payload()).toContain("08006");
    expect(s.capture).toHaveBeenCalledTimes(2);
  });

  it("does not invoke getters or toJSON or forward cycles to diagnostic sinks", () => {
    const s = sinks(); const getter = vi.fn(() => OTHER), toJSON = vi.fn(() => OTHER);
    const context: Record<string, unknown> = { toJSON }; context['self'] = context;
    Object.defineProperty(context, "secret", { get: getter, enumerable: true });
    reportLovableError(new Error("ordinary"), context);
    expect(getter).not.toHaveBeenCalled(); expect(toJSON).not.toHaveBeenCalled();
    expect(s.payload()).not.toContain(OTHER); expect(s.payload()).toContain("circular");
  });

  it("preserves ordinary diagnostic message, name, stack, cause, metadata and delivery options", () => {
    const s = sinks(); const error = new TypeError("Network connection failed", { cause: new Error("Timeout after 10 seconds") });
    error.stack = "TypeError: Network connection failed\n at load (app.js:12:3)";
    reportLovableError(error, { requestId: "req-123", status: 503, boundary: "reader" });
    const reported = s.capture.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error); expect(reported.name).toBe("TypeError");
    expect(reported.message).toBe(error.message); expect(reported.stack).toBe(error.stack);
    expect(reported.cause.message).toBe("Timeout after 10 seconds");
    expect(s.capture.mock.calls[0]?.[1]).toMatchObject({ requestId: "req-123", status: 503, boundary: "reader", route: "/" });
    expect(s.capture.mock.calls[0]?.[2]).toEqual({ mechanism: "react_error_boundary", handled: false, severity: "error" });
    expect(s.runtime.mock.calls[0]?.[0]).toEqual({ message: error.message, stack: error.stack, filename: "/" });
  });

  it("does not forward unidentifiable longer IDs or ordinary UUIDs as false token matches", () => {
    const s = sinks(); reportLovableError("id=" + "a".repeat(44), { storyId: "11111111-2222-4333-8444-555555555555" });
    expect(s.payload()).toContain("a".repeat(44)); expect(s.payload()).toContain("11111111-2222-4333-8444-555555555555");
  });

  it("sanitizes the console reporting path without losing stack detail", async () => {
    const original = console.error; const emitted = vi.fn(); console.error = emitted;
    try {
      vi.resetModules(); await import("@/lib/error-capture");
      const error = new Error(`Request /s/${OTHER}`, { cause: new Error(`token ${OTHER}`) });
      error.stack = `Error: /s/${OTHER}\n at handler (server.js:11:2)`;
      console.error(error, { path: `/s/${OTHER}` }, `standalone ${OTHER}`);
      const payload = serialize(emitted.mock.calls);
      expect(payload).not.toContain(OTHER); expect(payload).toContain("server.js:11:2");
      expect(payload).toContain("caused by");
    } finally { console.error = original; }
  });

  it("bounded copies never leak data from deep or unreadable diagnostics", () => {
    const deep: Record<string, unknown> = {}; let current = deep;
    for (let i = 0; i < 12; i++) { const next: Record<string, unknown> = {}; current['next'] = next; current = next; }
    current['token'] = OTHER;
    expect(serialize(sanitizeDiagnostic(deep))).not.toContain(OTHER);
    expect(serialize(sanitizeDiagnostic(deep))).toContain("depth limit");
  });
});