import path from "node:path";
import { describe, expect, it } from "vitest";
import { fixDocuments } from "../src/fix.js";
import { sceneJsonSchema } from "../src/schema.js";
import { formatIssue, loadSceneFile, validateScene } from "../src/validate.js";

const base = (extra: Record<string, unknown> = {}) => ({
  duration: 2,
  ...extra,
});

const sphere = (id: string, extra: Record<string, unknown> = {}) => ({
  type: "mesh",
  id,
  geometry: { type: "sphere" },
  material: "m",
  ...extra,
});

describe("sceneJsonSchema", () => {
  it("produces a draft 2020-12 input schema with the main scene sections", () => {
    const schema = sceneJsonSchema();
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.type).toBe("object");
    const properties = schema.properties as Record<string, unknown>;
    for (const key of ["version", "canvas", "fps", "duration", "background", "camera", "materials", "entities", "overlays", "tracks"]) {
      expect(properties).toHaveProperty(key);
    }
  });
});

describe("validateScene", () => {
  it("applies defaults to a minimal scene", () => {
    const result = validateScene(base());
    expect(result.ok).toBe(true);
    expect(result.scene?.version).toBe(1);
    expect(result.scene?.canvas).toEqual({ width: 1920, height: 1080 });
    expect(result.scene?.fps).toBe(30);
    expect(result.scene?.background.type).toBe("solid");
    expect(result.scene?.materials).toEqual({});
  });

  it("reports schema errors with JSON pointers", () => {
    const result = validateScene(base({ duration: -1, extra: true }));
    expect(result.ok).toBe(false);
    const paths = result.issues.map((issue) => issue.path);
    expect(paths).toContain("/duration");
    expect(paths).toContain("/extra");
    expect(result.issues.find((issue) => issue.path === "/extra")?.code).toBe("schema.unknown_property");
    expect(result.issues.find((issue) => issue.path === "/extra")?.hint).toMatch(/sceneproof schema/);
  });

  it("rejects missing duration", () => {
    const result = validateScene({});
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.path === "/duration")).toBe(true);
  });

  it("rejects odd canvas dimensions", () => {
    const result = validateScene(base({ canvas: { width: 1281, height: 720 } }));
    expect(result.ok).toBe(false);
    expect(result.issues).toContainEqual(expect.objectContaining({ code: "canvas.odd_dimensions", path: "/canvas" }));
  });

  it("rejects scenes above the frame limit", () => {
    const result = validateScene(base({ duration: 400, fps: 120 }));
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === "scene.too_many_frames")).toBe(true);
  });

  it("requires strictly increasing gradient stops", () => {
    const result = validateScene(
      base({
        background: {
          type: "linear",
          stops: [
            { color: "#000000", at: 0 },
            { color: "#ffffff", at: 0 },
          ],
        },
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === "background.stops_order")).toBe(true);
  });

  it("rejects unknown, duplicate, and reserved IDs", () => {
    const result = validateScene(
      base({
        materials: { m: { color: "#ffffff" } },
        entities: [sphere("camera"), sphere("hero"), sphere("hero")],
      }),
    );
    expect(result.ok).toBe(false);
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain("id.reserved");
    expect(codes).toContain("id.duplicate");
  });

  it("validates parents and detects cycles", () => {
    const result = validateScene(
      base({
        materials: { m: { color: "#ffffff" } },
        entities: [
          { type: "group", id: "a", parent: "b" },
          { type: "group", id: "b", parent: "a" },
          sphere("mesh", { parent: "missing" }),
          sphere("mesh2", { parent: "a" }),
          sphere("mesh3", { parent: "mesh" }),
        ],
      }),
    );
    const codes = new Set(result.issues.map((issue) => issue.code));
    expect(codes.has("entity.parent_cycle")).toBe(true);
    expect(codes.has("entity.parent_unknown")).toBe(true);
    expect(codes.has("entity.parent_not_group")).toBe(true);
  });

  it("reports missing materials", () => {
    const result = validateScene(base({ entities: [sphere("hero")] }));
    expect(result.ok).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: "material.missing", path: "/entities/0/material" }),
    );
  });

  it("rejects unsafe or unsupported model paths", () => {
    const cases = [
      { src: "../secret.glb", code: "model.unsafe_path" },
      { src: "/etc/passwd.glb", code: "model.unsafe_path" },
      { src: "https://example.com/model.glb", code: "model.unsafe_path" },
      { src: "assets/model.glb?download=1", code: "model.unsafe_path" },
      { src: "assets/model.glb#fragment", code: "model.unsafe_path" },
      { src: "assets/model.obj", code: "model.unsupported_format" },
    ];
    for (const item of cases) {
      const result = validateScene(base({ entities: [{ type: "model", id: "hero", src: item.src }] }));
      expect(result.ok, item.src).toBe(false);
      expect(result.issues.map((issue) => issue.code), item.src).toContain(item.code);
    }
  });

  it("checks model files against the scene directory when requested", () => {
    const dir = path.join(process.cwd(), "test", "fixtures");
    const missing = validateScene(base({ entities: [{ type: "model", id: "hero", src: "missing.glb" }] }), {
      sceneDir: dir,
      checkAssets: true,
    });
    expect(missing.ok).toBe(false);
    expect(missing.issues.some((issue) => issue.code === "asset.missing")).toBe(true);

    const present = loadSceneFile(path.join(dir, "model-scene.json"));
    expect(present.ok).toBe(true);
    expect(present.sceneDir).toBe(dir);
    expect(present.issues).toEqual([]);
  });

  it("validates tracks exhaustively", () => {
    const result = validateScene(
      base({
        duration: 2,
        materials: { m: { color: "#ffffff" } },
        entities: [sphere("hero"), { type: "group", id: "rig" }],
        overlays: [{ id: "caption", text: "Hi" }],
        tracks: [
          { target: "missing", property: "opacity", keys: [{ t: 0, value: 1 }] },
          { target: "rig", property: "opacity", keys: [{ t: 0, value: 1 }] },
          { target: "camera", property: "fov", keys: [{ t: 0, value: 30 }, { t: 0, value: 40 }, { t: 3, value: 50 }] },
          { target: "camera", property: "fov", keys: [{ t: 0, value: 30 }] },
          { target: "hero", property: "position", keys: [{ t: 0, value: 1 }] },
          { target: "hero", property: "opacity", keys: [{ t: 0, value: [1, 1, 1] }] },
          { target: "caption", property: "x", keys: [{ t: 0, value: 0.5 }] },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    const codes = new Set(result.issues.map((issue) => issue.code));
    for (const code of [
      "track.target_unknown",
      "track.property_unsupported",
      "track.time_order",
      "track.time_out_of_bounds",
      "track.duplicate",
      "track.value_type",
    ]) {
      expect(codes.has(code), code).toBe(true);
    }
  });
});

describe("fixDocuments", () => {
  it("suggests numeric replacements for numeric bounds but not for strings", () => {
    const result = fixDocuments({
      duration: 2,
      canvas: { width: 8, height: 108 },
      overlays: [{ id: "o", text: "" }],
    });
    expect(result.ok).toBe(false);
    expect(result.scene).toMatchObject({
      canvas: { width: 16, height: 108 },
      overlays: [{ id: "o", text: "" }],
    });
    expect(result.applied.some((step) => step.path === "/canvas/width")).toBe(true);
    const remaining = result.remainingIssues.find((issue) => issue.path === "/overlays/0/text");
    expect(remaining?.code).toBe("schema.too_small");
    expect(remaining?.suggestedPatch).toBeUndefined();
  });
});

describe("loadSceneFile", () => {
  it("loads and validates the shipped launch example", () => {
    const loaded = loadSceneFile(path.join(process.cwd(), "examples", "launch.json"));
    expect(loaded.ok).toBe(true);
    expect(loaded.scene?.meta.title).toContain("AURA One");
    expect(loaded.scene?.entities.length).toBeGreaterThan(10);
    expect(loaded.scene?.overlays.length).toBe(4);
  });

  it("reports missing and malformed files cleanly", () => {
    const missing = loadSceneFile(path.join(process.cwd(), "does-not-exist.json"));
    expect(missing.ok).toBe(false);
    expect(missing.issues[0]?.code).toBe("scene.not_found");

    const invalid = loadSceneFile(path.join(process.cwd(), "package.json"));
    expect(invalid.ok).toBe(false);
    expect(invalid.issues.some((issue) => issue.path === "/duration")).toBe(true);
  });

  it("formats issues with code, location, and hint", () => {
    const text = formatIssue({
      code: "demo.code",
      severity: "error",
      path: "/a/b",
      message: "Something is wrong",
      hint: "Fix it",
    });
    expect(text).toContain("ERROR [demo.code] at /a/b: Something is wrong");
    expect(text).toContain("hint: Fix it");
  });
});
