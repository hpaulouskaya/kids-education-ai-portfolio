import { describe, expect, it } from "vitest";
import { mockStory } from "@/data/mockStory";
import { fetchCloudStory, listSceneImages } from "@/lib/cloud-read";

const ID = "11111111-2222-4333-8444-555555555555";
type Row = { id: string; owner_id: string; saved_at: string | null; story: unknown; story_type: string };

function fake(userId: string, rows: Row[], o: { dbError?: boolean; throws?: boolean; list?: { name: string }[] | "error"; tombstones?: string[] } = {}) {
  const calls: string[] = [];
  const client = {
    from: (t: string) => {
      if (t === "deleted_stories") { let tid = ""; const tq = { select: () => tq, eq: (_: string, v: string) => { tid = v; return tq; }, maybeSingle: async () => { if (o.throws) throw new Error("network"); return { data: (o.tombstones ?? []).includes(tid) ? { story_id: tid } : null, error: null }; } }; return tq; }
      let id = ""; let completeOnly = false;
      const q = {
        select: () => q,
        eq: (_: string, v: string) => { id = v; return q; },
        not: () => { completeOnly = true; return q; },
        maybeSingle: async () => {
          calls.push("select");
          if (o.throws) throw new Error("network");
          if (o.dbError) return { data: null, error: { message: "secret detail" } };
          const r = rows.find((x) => x.id === id && x.owner_id === userId && (!completeOnly || x.saved_at));
          return { data: r ?? null, error: null };
        },
        insert: () => { calls.push("write"); }, update: () => { calls.push("write"); }, upsert: () => { calls.push("write"); },
      };
      return q;
    },
    storage: { from: () => ({
      list: async () => (o.list === "error" ? { data: null, error: new Error("x") } : { data: o.list ?? [], error: null }),
      upload: () => calls.push("write"),
    }) },
  };
  return { client: client as never, calls };
}
const row = (over: Partial<Row> = {}): Row => ({ id: ID, owner_id: "A", saved_at: "2026-01-01", story: mockStory, story_type: "social", ...over });

describe("fetchCloudStory", () => {
  it("a deleted (tombstoned) story is not found even if its row still exists", async () => {
    expect(await fetchCloudStory(ID, fake("A", [row()], { tombstones: [ID] }).client)).toEqual({ kind: "not_found" });
  });
  it("returns the owner's completed story unchanged", async () => {
    const r = await fetchCloudStory(ID, fake("A", [row()]).client);
    expect(r).toEqual({ kind: "ok", story: mockStory, storyType: "social" });
  });
  it("treats an incomplete story as not found", async () => {
    expect((await fetchCloudStory(ID, fake("A", [row({ saved_at: null })]).client)).kind).toBe("not_found");
  });
  it("gives another account the same not-found answer", async () => {
    expect((await fetchCloudStory(ID, fake("B", [row()]).client)).kind).toBe("not_found");
  });
  it("rejects a malformed id without querying", async () => {
    const f = fake("A", [row()]);
    expect((await fetchCloudStory("abc", f.client)).kind).toBe("invalid_id");
    expect(f.calls).toEqual([]);
  });
  it("separates database errors from not-found", async () => {
    expect((await fetchCloudStory(ID, fake("A", [], { dbError: true }).client)).kind).toBe("error");
    expect((await fetchCloudStory(ID, fake("A", [], { throws: true }).client)).kind).toBe("error");
  });
  it("flags unreadable stored JSON", async () => {
    expect((await fetchCloudStory(ID, fake("A", [row({ story: { title: 1 } })]).client)).kind).toBe("unsupported");
  });
  it("never writes", async () => {
    const f = fake("A", [row()]);
    await fetchCloudStory(ID, f.client);
    expect(f.calls).toEqual(["select"]);
  });
});

describe("listSceneImages", () => {
  it("maps real filenames, including gaps", async () => {
    const list = [{ name: "scene-5.webp" }, { name: "scene-2.webp" }, { name: "other.txt" }];
    expect(await listSceneImages("A", ID, fake("A", [], { list }).client)).toEqual([2, 5]);
  });
  it("returns an empty list for a legitimately empty folder", async () => {
    expect(await listSceneImages("A", ID, fake("A", [], { list: [] }).client)).toEqual([]);
  });
  it("throws on listing failure instead of reporting zero pictures", async () => {
    await expect(listSceneImages("A", ID, fake("A", [], { list: "error" }).client)).rejects.toThrow();
  });
});
