import { describe, expect, it } from "vitest";
import { applyJsonPatch, hashJson, PatchError, type JsonPatchOperation } from "../src/patch.js";

describe("applyJsonPatch", () => {
  it("applies add, replace, remove, move, copy, and test atomically", () => {
    const doc = { a: { b: [1, 2] }, x: "old" };
    const patch: JsonPatchOperation[] = [
      { op: "test", path: "/x", value: "old" },
      { op: "add", path: "/a/b/-", value: 3 },
      { op: "add", path: "/a/b/1", value: 9 },
      { op: "replace", path: "/x", value: "new" },
      { op: "copy", from: "/x", path: "/copied" },
      { op: "move", from: "/a/b/0", path: "/moved" },
      { op: "remove", path: "/a/b/1" },
    ];
    const result = applyJsonPatch(doc, patch);
    expect(result).toEqual({ a: { b: [9, 3] }, x: "new", copied: "new", moved: 1 });
    expect(doc).toEqual({ a: { b: [1, 2] }, x: "old" });
  });

  it("supports root replacement and escaped pointer tokens", () => {
    const doc = { "a/b": { "~key": 1 } };
    expect(applyJsonPatch(doc, [{ op: "replace", path: "/a~1b/~0key", value: 2 }])).toEqual({
      "a/b": { "~key": 2 },
    });
    expect(applyJsonPatch(doc, [{ op: "replace", path: "", value: { fresh: true } }])).toEqual({ fresh: true });
  });

  it("rolls back earlier operations when a later operation fails", () => {
    const doc = { a: 1 };
    expect(() =>
      applyJsonPatch(doc, [
        { op: "replace", path: "/a", value: 2 },
        { op: "test", path: "/a", value: 1 },
      ]),
    ).toThrowError(PatchError);
    expect(doc).toEqual({ a: 1 });
  });

  it("rejects invalid indices, missing paths, bad pointers, and invalid moves", () => {
    expect(() => applyJsonPatch({ a: [1] }, [{ op: "add", path: "/a/2", value: 2 }])).toThrow(/outside length/);
    expect(() => applyJsonPatch({ a: [] }, [{ op: "remove", path: "/a/0" }])).toThrow(/outside length/);
    expect(() => applyJsonPatch({}, [{ op: "replace", path: "/missing", value: 1 }])).toThrow(/does not exist/);
    expect(() => applyJsonPatch({ "a~b": 1 }, [{ op: "remove", path: "/a~2b" }])).toThrow(/Invalid JSON Pointer/);
    expect(() => applyJsonPatch({ a: { b: 1 } }, [{ op: "move", from: "/a", path: "/a/b" }])).toThrow(/own children/);
  });

  it("defines an own __proto__ property without changing the prototype", () => {
    const result = applyJsonPatch({}, [
      { op: "add", path: "/__proto__", value: { polluted: true } },
      { op: "add", path: "/safe", value: 1 },
    ]) as Record<string, unknown>;
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.hasOwn(result, "__proto__")).toBe(true);
    expect(result.__proto__).toEqual({ polluted: true });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(result.safe).toBe(1);
  });

  it("hashes canonically ordered JSON with undefined object values omitted", () => {
    expect(hashJson({ a: 1, b: { c: 2, d: 3 } })).toBe(hashJson({ b: { d: 3, c: 2 }, a: 1 }));
    expect(hashJson({ a: 1, b: undefined })).toBe(hashJson({ a: 1 }));
    expect(hashJson({ a: 1 })).not.toBe(hashJson({ a: 2 }));
  });

  it("rejects non-JSON values and reports operation index", () => {
    try {
      applyJsonPatch({}, [{ op: "add", path: "/a", value: Number.NaN }]);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PatchError);
      expect((error as PatchError).index).toBe(0);
    }
  });
});
