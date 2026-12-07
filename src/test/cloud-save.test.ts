import { describe, expect, it } from "vitest";
import { mockStory } from "@/data/mockStory";
import { getCloudStatus, imagePath, saveApprovedStory } from "@/lib/cloud-save";

type Row = { id: string; owner_id: string; saved_at: string | null; image_count: number; story: unknown };

/** Minimal fake of the Data API + storage, scoped to one signed-in user like RLS. */
const tombQ = (ids: string[]) => { let id = ""; const q: Record<string, unknown> = {}; Object.assign(q, { select: () => q, eq: (_: string, v: string) => { id = v; return q; }, maybeSingle: async () => ({ data: ids.includes(id) ? { story_id: id } : null, error: null }) }); return q; };
function fakeCloud(userId: string, rows: Row[] = [], opts: { failUploadAt?: number; failUpdate?: boolean; tombstones?: string[] } = {}) {
  const uploads: string[] = [];
  let uploadCalls = 0;
  const visible = (id: string) => rows.find((r) => r.id === id && r.owner_id === userId);
  const client = {
    from: (t: string) => {
      if (t === "deleted_stories") return tombQ(opts.tombstones ?? []);
      const f: Record<string, unknown> = {};
      let id = ""; let onlyIncomplete = false; let patch: Partial<Row> | null = null;
      const run = async () => {
        if (patch) {
          if (opts.failUpdate) return { error: new Error("update failed") };
          const r = visible(id);
          if (r && (!onlyIncomplete || r.saved_at === null)) Object.assign(r, patch);
          return { error: null };
        }
        return { data: visible(id) ?? null, error: null };
      };
      Object.assign(f, {
        select: () => f,
        eq: (_: string, v: string) => { id = v; return f; },
        is: () => { onlyIncomplete = true; return run(); },
        maybeSingle: run,
        update: (p: Partial<Row>) => { patch = p; return f; },
        upsert: async (row: { id: string; story: unknown }) => {
          if (rows.some((r) => r.id === row.id)) return { error: null }; // ignoreDuplicates
          rows.push({ id: row.id, owner_id: userId, saved_at: null, image_count: 0, story: row.story });
          return { error: null };
        },
      });
      return f;
    },
    storage: { from: () => ({ upload: async (path: string) => {
      uploadCalls++;
      if (opts.failUploadAt === uploadCalls) return { error: new Error("upload failed") };
      uploads.push(path); return { error: null };
    } }) },
  };
  return { client: client as never, rows, uploads, opts };
}

const deps = (client: never, withImages = true) => ({
  client,
  loadImage: async () => (withImages ? new Blob(["x"]) : null),
  toWebp: async (b: Blob) => b,
});
const args = { story: mockStory, storyId: "s1", userId: "u1", storyType: "social" };

describe("cloud story saving", () => {
  it("saves once under the stable id with six pictures at fixed paths", async () => {
    const c = fakeCloud("u1");
    const res = await saveApprovedStory(args, deps(c.client));
    expect(res).toEqual({ ok: true, imageCount: 6, alreadySaved: false });
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]!.saved_at).not.toBeNull();
    expect(c.uploads[0]).toBe(imagePath("u1", "s1", 1));
    expect(c.uploads[0]).toBe("u1/s1/scene-1.webp");
  });

  it("a story without pictures is fully saved with image_count 0", async () => {
    const c = fakeCloud("u1");
    const res = await saveApprovedStory(args, deps(c.client, false));
    expect(res).toEqual({ ok: true, imageCount: 0, alreadySaved: false });
    expect(await getCloudStatus("s1", c.client)).toBe("saved");
  });

  it("upload failure is not reported as saved and leaves the row incomplete", async () => {
    const c = fakeCloud("u1", [], { failUploadAt: 3 });
    const res = await saveApprovedStory(args, deps(c.client));
    expect(res.ok).toBe(false);
    expect(await getCloudStatus("s1", c.client)).toBe("incomplete");
  });

  it("retry after partial upload completes without a duplicate row", async () => {
    const c = fakeCloud("u1", [], { failUploadAt: 3 });
    await saveApprovedStory(args, deps(c.client));
    delete c.opts.failUploadAt;
    const res = await saveApprovedStory(args, deps(c.client));
    expect(res.ok).toBe(true);
    expect(c.rows).toHaveLength(1);
  });

  it("failed final update is not reported as saved; retry completes", async () => {
    const c = fakeCloud("u1", [], { failUpdate: true });
    expect((await saveApprovedStory(args, deps(c.client))).ok).toBe(false);
    c.opts.failUpdate = false;
    expect((await saveApprovedStory(args, deps(c.client))).ok).toBe(true);
  });

  it("a completed story is never rewritten by a retry", async () => {
    const done: Row = { id: "s1", owner_id: "u1", saved_at: "2026-01-01T00:00:00Z", image_count: 6, story: { original: true } };
    const c = fakeCloud("u1", [done]);
    const res = await saveApprovedStory(args, deps(c.client, false));
    expect(res).toEqual({ ok: true, imageCount: 6, alreadySaved: true });
    expect(c.uploads).toHaveLength(0);
    expect(done).toMatchObject({ saved_at: "2026-01-01T00:00:00Z", image_count: 6, story: { original: true } });
  });

  it("another account never sees the story as saved", async () => {
    const done: Row = { id: "s1", owner_id: "u1", saved_at: "2026-01-01T00:00:00Z", image_count: 6, story: {} };
    const c = fakeCloud("u2", [done]);
    expect(await getCloudStatus("s1", c.client)).toBe("not_saved");
    const res = await saveApprovedStory({ ...args, userId: "u2" }, deps(c.client, false));
    expect(res.ok).toBe(false);
  });

  it("a tombstoned story reports deleted and is never re-saved", async () => {
    const c = fakeCloud("u1", [], { tombstones: ["s1"] });
    expect(await getCloudStatus("s1", c.client)).toBe("deleted");
    expect(await saveApprovedStory(args, deps(c.client))).toEqual({ ok: false, error: "deleted" });
    expect(c.rows).toHaveLength(0); expect(c.uploads).toHaveLength(0);
  });
  it("a failed tombstone lookup is an error, never 'not deleted'", async () => {
    const client = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: new Error("x") }) }) }) }) } as never;
    await expect(getCloudStatus("s1", client)).rejects.toBeTruthy();
  });
});

describe("deletion marker status", () => {
  const client = (row: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }) }) as never;
  it("marker without completed_at is pending; with it is deleted", async () => {
    expect(await getCloudStatus("s1", client({ story_id: "s1", completed_at: null }))).toBe("deletion_pending");
    expect(await getCloudStatus("s1", client({ story_id: "s1", completed_at: "2026-01-01" }))).toBe("deleted");
  });
});
