import { describe, expect, it, vi } from "vitest";
import { LIBRARY_COLUMNS, LIBRARY_LIMIT, listSavedStories } from "@/lib/cloud-library";

function fakeClient(result: { data: unknown; error: unknown } | Error, pending: { data: unknown; error: unknown } = { data: [], error: null }) {
  const calls: { m: string; a: unknown[] }[] = [];
  const q: Record<string, (...a: unknown[]) => unknown> = {};
  let table = "";
  for (const m of ["select", "not", "order", "is", "insert", "update", "upsert", "delete"]) q[m] = (...a) => { calls.push({ m, a }); return q; };
  q["limit"] = (...a) => { calls.push({ m: "limit", a }); if (table === "deleted_stories") return Promise.resolve(pending); return result instanceof Error ? Promise.reject(result) : Promise.resolve(result); };
  const storage = vi.fn();
  return { client: { from: (t: string) => { table = t; calls.push({ m: "from", a: [t] }); return q; }, storage } as never, calls, storage };
}
const row = (i: number) => ({ id: `id-${i}`, title: `T${i}`, story_type: "discover", language: "ru", child_age: 6, image_count: 6, saved_at: `2026-11-${String(10 + (i % 15)).padStart(2, "0")}T00:00:00Z` });

describe("listSavedStories", () => {
  it("selects metadata only, completed only, newest first with id tiebreak, and writes nothing", async () => {
    const f = fakeClient({ data: [row(1)], error: null });
    const r = await listSavedStories(f.client);
    expect(r).toEqual({ kind: "ok", hasMore: false, pendingIds: [], items: [{ id: "id-1", title: "T1", storyType: "discover", language: "ru", childAge: 6, imageCount: 6, savedAt: row(1).saved_at }] });
    const names = f.calls.map((c) => c.m);
    expect(f.calls[0]).toEqual({ m: "from", a: ["deleted_stories"] });
    expect(f.calls.filter((c) => c.m === "from").map((c) => c.a[0])).toEqual(["deleted_stories", "stories"]);
    expect(f.calls.filter((c) => c.m === "select")[1]!.a[0]).toBe(LIBRARY_COLUMNS);
    expect(LIBRARY_COLUMNS).not.toMatch(/\bstory\b(?!_)/);
    expect(f.calls.find((c) => c.m === "not")!.a).toEqual(["saved_at", "is", null]);
    expect(f.calls.filter((c) => c.m === "order").map((c) => c.a)).toEqual([["saved_at", { ascending: false }], ["id", { ascending: false }]]);
    expect(names).not.toContain("insert"); expect(names).not.toContain("update"); expect(names).not.toContain("upsert"); expect(names).not.toContain("delete");
    expect(f.storage).not.toHaveBeenCalled();
  });

  it("asks for one extra row and reports hasMore without exceeding the limit", async () => {
    const f = fakeClient({ data: Array.from({ length: LIBRARY_LIMIT + 1 }, (_, i) => row(i)), error: null });
    const r = await listSavedStories(f.client);
    expect(f.calls.filter((c) => c.m === "limit")[1]!.a[0]).toBe(LIBRARY_LIMIT + 1);
    expect(r.kind === "ok" && r.items.length).toBe(LIBRARY_LIMIT);
    expect(r.kind === "ok" && r.hasMore).toBe(true);
  });

  it("exactly the limit is not 'more'", async () => {
    const r = await listSavedStories(fakeClient({ data: Array.from({ length: LIBRARY_LIMIT }, (_, i) => row(i)), error: null }).client);
    expect(r.kind === "ok" && r.hasMore).toBe(false);
  });

  it("API error or network failure → error (never an empty library)", async () => {
    expect(await listSavedStories(fakeClient({ data: null, error: { message: "x" } }).client)).toEqual({ kind: "error" });
    expect(await listSavedStories(fakeClient(new Error("net")).client)).toEqual({ kind: "error" });
  });

  it("pending deletions are excluded inside the query (never consume the limit)", async () => {
    const f = fakeClient({ data: [row(1)], error: null }, { data: [{ story_id: "p1" }, { story_id: "p2" }], error: null });
    const r = await listSavedStories(f.client);
    expect(f.calls.filter((c) => c.m === "not").map((c) => c.a)).toEqual([["saved_at", "is", null], ["id", "in", "(p1,p2)"]]);
    expect(r.kind === "ok" && r.pendingIds).toEqual(["p1", "p2"]);
  });
  it("a failed pending lookup is an error, not an empty library", async () => {
    expect(await listSavedStories(fakeClient({ data: [row(1)], error: null }, { data: null, error: { message: "x" } }).client)).toEqual({ kind: "error" });
  });
});
