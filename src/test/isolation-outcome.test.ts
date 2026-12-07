import { describe, expect, it } from "vitest";
import { isolationStatus } from "../../scripts/isolation-outcome";

describe("real isolation report verdicts", () => {
  it("fails a successful foreign download instead of treating a predicate as truthy", () => {
    expect(isolationStatus({ kind: "allowed", detail: "34 bytes" }, o => o.kind === "denied")).toBe("FAIL");
  });
  it("passes an expected authorization denial", () => {
    expect(isolationStatus({ kind: "denied", detail: "403 row-level security" }, o => o.kind === "denied")).toBe("PASS");
  });
  it("reports timeout as inconclusive even if a predicate returns true", () => {
    expect(isolationStatus({ kind: "network", detail: "timeout" }, () => true)).toBe("INCONCLUSIVE");
  });
  it("fails unexpected API errors even if a predicate returns true", () => {
    expect(isolationStatus({ kind: "unexpected", detail: "500" }, () => true)).toBe("FAIL");
  });
});