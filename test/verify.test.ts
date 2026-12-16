import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { RuntimeProbe } from "../src/probe.js";
import { verifySampleTimes } from "../src/renderer.js";
import type { Scene } from "../src/schema.js";
import { validateScene } from "../src/validate.js";
import {
  evaluateExpectations,
  loadExpectationsFile,
  validateExpectations,
  type Expectation,
  type ExpectationsFile,
} from "../src/verify.js";

const input = {
  duration: 4,
  materials: { body: {} },
  entities: [
    { type: "mesh", id: "box", geometry: { type: "box" }, material: "body" },
    { type: "group", id: "rig" },
  ],
  overlays: [{ id: "title", text: "Halo" }],
};
const loaded = validateScene(input);
if (!loaded.ok || !loaded.scene) throw new Error("verify fixture failed to validate");
const scene: Scene = loaded.scene;

const tmpDir = mkdtempSync(path.join(os.tmpdir(), "sceneproof-verify-"));
afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

function probe(
  time: number,
  options: {
    title?: { present?: boolean; inFrame?: boolean };
    box?: { present?: boolean; inFrame?: boolean };
    position?: [number, number, number];
  } = {},
): RuntimeProbe {
  const title = { present: true, inFrame: true, ...options.title };
  const box = { present: true, inFrame: true, ...options.box };
  return {
    time,
    width: 1280,
    height: 720,
    overlays: [
      {
        id: "title",
        opacity: title.present ? 1 : 0,
        present: title.present,
        inFrame: title.inFrame,
        visible: title.present && title.inFrame,
        rect: { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 },
      },
    ],
    entities: [
      {
        id: "box",
        type: "mesh",
        opacity: box.present ? 1 : 0,
        present: box.present,
        inFrame: box.inFrame,
        visible: box.present && box.inFrame,
        position: options.position ?? [0, 0, 0],
      },
    ],
  };
}

describe("validateExpectations", () => {
  it("accepts a valid expectations file", () => {
    const result = validateExpectations(
      {
        version: 1,
        expectations: [
          { id: "title-visible", type: "visible", target: "title", during: [0, 2] },
          { id: "box-rises", type: "moves", target: "box", axis: "y", minDelta: 0.5 },
          { id: "box-before-title", type: "appearsBefore", first: "box", then: "title" },
        ],
      },
      scene,
    );
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.expectations?.expectations).toHaveLength(3);
  });

  it("reports semantic issues with JSON pointers", () => {
    const result = validateExpectations(
      {
        version: 1,
        expectations: [
          { id: "a", type: "visible", target: "missing" },
          { id: "b", type: "hidden", target: "rig" },
          { id: "c", type: "visible", target: "title", during: [2, 1] },
          { id: "d", type: "hidden", target: "box", during: [0, 9] },
          { id: "e", type: "moves", target: "title", axis: "x", minDelta: 1 },
          { id: "a", type: "staysInFrame", target: "box" },
          { id: "f", type: "appearsBefore", first: "box", then: "box" },
        ],
      },
      scene,
    );
    expect(result.ok).toBe(false);
    const byCode = new Map(result.issues.map((issue) => [issue.code, issue]));
    expect(byCode.get("expectation.target_unknown")?.path).toBe("/expectations/0/target");
    const unsupported = result.issues.filter((issue) => issue.code === "expectation.target_unsupported");
    expect(unsupported.map((issue) => issue.path)).toEqual([
      "/expectations/1/target",
      "/expectations/4/target",
    ]);
    expect(unsupported[0]?.message).toContain("group");
    expect(unsupported[1]?.message).toContain("overlay");
    expect(byCode.get("expectation.window_order")?.path).toBe("/expectations/2/during");
    expect(byCode.get("expectation.window_out_of_bounds")?.path).toBe("/expectations/3/during/1");
    expect(byCode.get("expectation.id_duplicate")?.path).toBe("/expectations/5/id");
    expect(byCode.get("expectation.same_target")?.path).toBe("/expectations/6/then");
  });

  it("reports schema issues for malformed files", () => {
    const result = validateExpectations({ version: 2, expectations: [], extra: true }, scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === "schema.invalid_value")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "schema.too_small")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "schema.unknown_property")).toBe(true);
  });
});

describe("loadExpectationsFile", () => {
  it("loads a valid file", () => {
    const file = path.join(tmpDir, "valid.expect.json");
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        expectations: [{ id: "box-visible", type: "visible", target: "box" }],
      }),
    );
    const result = loadExpectationsFile(file, scene);
    expect(result.ok).toBe(true);
    expect(result.file).toBe(file);
    expect(result.expectations?.expectations).toHaveLength(1);
  });

  it("reports missing, malformed, and invalid files", () => {
    const missing = loadExpectationsFile(path.join(tmpDir, "missing.json"), scene);
    expect(missing.ok).toBe(false);
    expect(missing.issues[0]?.code).toBe("expectations.not_found");

    const malformed = path.join(tmpDir, "broken.json");
    writeFileSync(malformed, "{ not json");
    const broken = loadExpectationsFile(malformed, scene);
    expect(broken.ok).toBe(false);
    expect(broken.issues[0]?.code).toBe("expectations.invalid_json");

    const invalid = path.join(tmpDir, "invalid.json");
    writeFileSync(
      invalid,
      JSON.stringify({
        version: 1,
        expectations: [{ id: "ghost", type: "visible", target: "ghost" }],
      }),
    );
    const ghost = loadExpectationsFile(invalid, scene);
    expect(ghost.ok).toBe(false);
    expect(ghost.issues[0]?.code).toBe("expectation.target_unknown");
  });
});

describe("evaluateExpectations", () => {
  const probes: RuntimeProbe[] = [
    probe(0, { title: { present: false }, position: [0, 0, 0] }),
    probe(1, { box: { inFrame: false }, position: [0, 1, 0] }),
    probe(2, { position: [0, 2, 0] }),
    probe(3, { title: { present: false }, box: { present: false, inFrame: false }, position: [0, 2, 0] }),
    probe(4, { title: { present: false }, position: [0, 3, 0] }),
  ];

  const file = (expectations: unknown[]): ExpectationsFile => {
    const result = validateExpectations({ version: 1, expectations }, scene);
    expect(result.ok).toBe(true);
    return result.expectations!;
  };

  it("evaluates visible, hidden, staysInFrame, appearsBefore, and moves", () => {
    const valid = file([
      { id: "title-visible", type: "visible", target: "title", during: [1, 2] },
      { id: "title-hidden-early", type: "hidden", target: "title", during: [0, 0.5] },
      { id: "box-stays", type: "staysInFrame", target: "box", during: [0, 4] },
      { id: "box-before-title", type: "appearsBefore", first: "box", then: "title" },
      { id: "box-rises", type: "moves", target: "box", axis: "y", minDelta: 2, during: [0, 4] },
      { id: "box-holds-x", type: "moves", target: "box", axis: "x", minDelta: 0, during: [0, 4] },
      { id: "title-before-box", type: "appearsBefore", first: "title", then: "box" },
      { id: "title-visible-too-long", type: "visible", target: "title" },
      { id: "box-stays-fails", type: "staysInFrame", target: "box", during: [0.5, 1.5] },
      { id: "box-falls", type: "moves", target: "box", axis: "y", minDelta: 4, during: [0, 4] },
      { id: "box-x-drops", type: "moves", target: "box", axis: "x", minDelta: -1, during: [0, 4] },
      { id: "no-samples", type: "visible", target: "box", during: [0.25, 0.75] },
    ]);
    const results = evaluateExpectations(scene, valid, [...probes].reverse());
    const byId = new Map(results.map((result) => [result.id, result]));

    expect(byId.get("title-visible")).toMatchObject({
      ok: true,
      actual: "visible at all 2 samples",
    });
    expect(byId.get("title-hidden-early")).toMatchObject({
      ok: true,
      actual: "hidden at all 1 samples",
    });
    expect(byId.get("box-stays")).toMatchObject({
      ok: false,
      actual: "out of frame at 1s",
    });
    expect(byId.get("box-stays")?.hint).toBeDefined();
    expect(byId.get("box-before-title")).toMatchObject({
      ok: true,
      actual: '"box" first visible at 0s, "title" at 1s',
    });
    expect(byId.get("box-rises")).toMatchObject({
      ok: true,
      actual: "y changed by 3 (0 -> 3)",
    });
    expect(byId.get("box-holds-x")?.ok).toBe(true);
    expect(byId.get("title-before-box")).toMatchObject({ ok: false });
    expect(byId.get("title-before-box")?.actual).toBe('"title" first visible at 1s, "box" at 0s');
    expect(byId.get("title-visible-too-long")).toMatchObject({
      ok: false,
      actual: "not visible at 0s, 3s, 4s",
    });
    expect(byId.get("box-stays-fails")?.actual).toBe("out of frame at 1s");
    expect(byId.get("box-stays-fails")?.trace).toEqual([
      { t: 1, present: true, inFrame: false, visible: false },
    ]);
    expect(byId.get("box-falls")).toMatchObject({
      ok: false,
      actual: "y changed by 3 (0 -> 3)",
    });
    expect(byId.get("box-x-drops")?.ok).toBe(false);
    expect(byId.get("no-samples")).toMatchObject({
      ok: false,
      actual: 'no samples for "box" in this window',
      trace: [],
    });

    const moveTrace = byId.get("box-rises")?.trace as { t: number; value: number }[];
    expect(moveTrace).toEqual([
      { t: 0, value: 0 },
      { t: 1, value: 1 },
      { t: 2, value: 2 },
      { t: 3, value: 2 },
      { t: 4, value: 3 },
    ]);
    const orderTrace = byId.get("box-before-title")?.trace as {
      t: number;
      first: boolean;
      then: boolean;
    }[];
    expect(orderTrace[0]).toEqual({ t: 0, first: true, then: false });
    expect(orderTrace[1]).toEqual({ t: 1, first: false, then: true });
    expect(orderTrace[3]).toEqual({ t: 3, first: false, then: false });
  });

  it("fails appearsBefore when a target never becomes visible", () => {
    const never = file([
      { id: "never", type: "appearsBefore", first: "box", then: "title" },
    ]);
    const hiddenProbes = [probe(0, { title: { present: false } }), probe(1, { title: { present: false } })];
    const results = evaluateExpectations(scene, never, hiddenProbes);
    expect(results[0]).toMatchObject({
      ok: false,
      actual: '"title" never becomes visible',
    });
    expect(results[0]?.hint).toContain('"title"');
  });

  it("fails appearsBefore when both appear at the same sample", () => {
    const same = file([{ id: "same", type: "appearsBefore", first: "box", then: "title" }]);
    const results = evaluateExpectations(scene, same, [probe(0), probe(1)]);
    expect(results[0]).toMatchObject({
      ok: false,
      actual: "both first visible at 0s",
    });
  });
});

describe("verifySampleTimes", () => {
  it("merges sampling grid with expectation window boundaries", () => {
    const expectations: Expectation[] = [
      { id: "a", type: "visible", target: "title", during: [0.3, 2.7] },
      { id: "b", type: "moves", target: "box", axis: "y", minDelta: 1, during: [0.1, 3.9] },
      { id: "c", type: "appearsBefore", first: "box", then: "title" },
      { id: "d", type: "visible", target: "title", during: [1, 3] },
    ];
    const times = verifySampleTimes(4, expectations, 1);
    expect(times).toEqual([0, 0.1, 0.3, 1, 2, 2.7, 3, 3.9, 4]);
  });
});
