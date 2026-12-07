import { describe, expect, it, vi } from "vitest";
import { deleteStory, finishDeletion, listPendingDeletions } from "@/lib/cloud-delete";
import { storyStore } from "@/lib/story-store";
import { mockStory } from "@/data/mockStory";

type Opts = { begin?: string | "error"; finish?: string[]; files?: string[]; listError?: boolean; removeError?: boolean; tomb?: boolean };
function fake(o: Opts = {}) {
  const log: string[] = [];
  let files = [...(o.files ?? [])];
  const finishes = [...(o.finish ?? ["deleted"])];
  const client = {
    rpc: async (fn: string) => {
      log.push(fn);
      if (fn === "begin_story_deletion") return o.begin === "error" ? { data: null, error: { message: "net" } } : { data: o.begin ?? "pending", error: null };
      if (files.length) return { data: "pictures_remain", error: null }; // real count in the database
      return { data: finishes.shift() ?? "deleted", error: null };
    },
    from: () => { const q = { select: () => q, eq: () => q, is: () => q, limit: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: o.tomb ? { story_id: "s" } : null, error: null }) }; return q; },
    storage: { from: () => ({
      list: async () => { log.push("list"); return o.listError ? { data: null, error: new Error("x") } : { data: files.map((n) => ({ name: n, id: n })), error: null }; },
      remove: async (p: string[]) => { log.push(`remove:${p.length}`); if (o.removeError) return { error: new Error("x") }; files = files.filter((f) => !p.some((x) => x.endsWith(f))); return { error: null }; },
    }) },
  };
  const clearLocal = vi.fn(async () => {});
  return { deps: { client: client as never, clearLocal }, log, clearLocal };
}

describe("deleteStory", () => {
  it.each([[0], [3], [6]])("with %i pictures: tombstone, remove all listed, then database-confirmed finish", async (n) => {
    const f = fake({ files: Array.from({ length: n }, (_, i) => `scene-${i + 1}.webp`) });
    expect(await deleteStory("s", "u", f.deps)).toBe("deleted");
    expect(f.log[0]).toBe("begin_story_deletion");
    expect(f.log.indexOf("finish_story_deletion")).toBeGreaterThan(f.log.indexOf("list"));
    if (n) expect(f.log).toContain(`remove:${n}`); else expect(f.log.some((l) => l.startsWith("remove"))).toBe(false);
    expect(f.clearLocal).toHaveBeenCalledWith("s");
  });

  it("begin failure with no confirmed tombstone → not_started (story stays visible), nothing removed", async () => {
    const f = fake({ begin: "error", files: ["scene-1.webp"] });
    expect(await deleteStory("s", "u", f.deps)).toBe("not_started");
    expect(f.log).toEqual(["begin_story_deletion"]);
  });

  it("lost begin reply but tombstone confirmed → continues", async () => {
    const f = fake({ begin: "error", tomb: true });
    expect(await deleteStory("s", "u", f.deps)).toBe("deleted");
  });

  it("not_found (not the owner) → not_started", async () => {
    expect(await deleteStory("s", "u", fake({ begin: "not_found" }).deps)).toBe("not_started");
  });

  it("listing or removal failure after tombstone → pending, never success; retry finishes", async () => {
    const a = fake({ listError: true, files: ["scene-1.webp"] });
    expect(await deleteStory("s", "u", a.deps)).toBe("pending");
    expect(a.clearLocal).not.toHaveBeenCalled();
    const b = fake({ removeError: true, files: ["scene-1.webp"] });
    expect(await deleteStory("s", "u", b.deps)).toBe("pending");
    expect(await finishDeletion("s", "u", fake({ files: ["scene-1.webp"] }).deps)).toBe("deleted");
  });

  it("unexpected finish result → pending; already_deleted counts as confirmed", async () => {
    expect(await finishDeletion("s", "u", fake({ finish: ["not_found"] }).deps)).toBe("pending");
    expect(await finishDeletion("s", "u", fake({ finish: ["already_deleted"] }).deps)).toBe("deleted");
  });

  it("pending lookup failure is an error, not 'no pending'", async () => {
    const client = { from: () => { const q = { select: () => q, is: () => q, limit: async () => ({ data: null, error: { message: "x" } }) }; return q; } } as never;
    expect(await listPendingDeletions(client)).toEqual({ kind: "error" });
  });
});

describe("local cleanup", () => {
  it("clears only the matching draft", () => {
    sessionStorage.clear();
    storyStore.setDraft(mockStory); storyStore.approveDraft();
    const id = storyStore.getDraftId()!;
    expect(storyStore.clearIfDraft("other-id")).toBe(false);
    expect(storyStore.getApproved()).not.toBeNull();
    expect(storyStore.clearIfDraft(id)).toBe(true);
    expect(storyStore.getApproved()).toBeNull(); expect(storyStore.getDraft()).toBeNull();
  });
});
