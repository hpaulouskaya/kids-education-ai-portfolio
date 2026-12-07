import { describe, expect, it } from "vitest";
import { safeRedirect } from "@/lib/safe-redirect";

describe("safeRedirect", () => {
  it("keeps same-site paths", () => expect(safeRedirect("/review")).toBe("/review"));
  it("rejects other sites", () => {
    expect(safeRedirect("https://evil.com")).toBe("/");
    expect(safeRedirect("//evil.com")).toBe("/");
  });
  it("never loops back to sign-in", () => expect(safeRedirect("/auth?x=1")).toBe("/"));
});
