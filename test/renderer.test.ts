import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkScene, renderStill, renderVideo, verifyScene } from "../src/renderer.js";
import type { Scene } from "../src/schema.js";
import { validateScene } from "../src/validate.js";
import { validateExpectations } from "../src/verify.js";

const input = {
  canvas: { width: 64, height: 64 },
  fps: 10,
  duration: 0.3,
  background: { type: "solid" as const, color: "#101820" },
  materials: { body: {} },
  entities: [
    {
      type: "mesh" as const,
      id: "box",
      geometry: { type: "box" as const },
      material: "body",
    },
  ],
};

const loaded = validateScene(input);
if (!loaded.ok || !loaded.scene) throw new Error("renderer fixture failed to validate");
const scene: Scene = loaded.scene;

const outputDir = mkdtempSync(path.join(os.tmpdir(), "sceneproof-renderer-"));

afterAll(() => {
  rmSync(outputDir, { recursive: true, force: true });
});

describe("renderer", () => {
  it("checks the timeline and renders a still", async () => {
    const check = await checkScene(scene, undefined, { samplesPerSecond: 4 });
    expect(check.ok).toBe(true);
    expect(check.samples).toBeGreaterThanOrEqual(2);
    expect(check.warnings).toEqual([]);

    const output = path.join(outputDir, "still.png");
    const still = await renderStill(scene, undefined, {
      output,
      time: 0.15,
      width: 64,
      height: 64,
    });
    expect(still.time).toBe(0.15);
    expect(still.width).toBe(64);
    expect(still.height).toBe(64);
    expect(still.bytes).toBeGreaterThan(100);
    expect(still.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(output).size).toBe(still.bytes);
    expect(readFileSync(output).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  it("suggests overlay moves only when x/y are not track-controlled", async () => {
    const offscreen = validateScene({
      ...input,
      overlays: [{ id: "note", text: "Offscreen note", x: 1.8, y: 0.5, fontSize: 40 }],
    });
    expect(offscreen.ok).toBe(true);
    const untracked = await checkScene(offscreen.scene!, undefined, { samplesPerSecond: 2 });
    const moveIssue = untracked.warnings.find(
      (issue) => issue.code === "overlay-offscreen" && issue.target === "note",
    );
    expect(moveIssue?.suggestedPatch).toEqual([
      { op: "replace", path: "/overlays/0/x", value: expect.any(Number) },
    ]);
    const moveValue = (moveIssue?.suggestedPatch?.[0] as { value: number }).value;
    expect(moveValue).toBeGreaterThanOrEqual(0);
    expect(moveValue).toBeLessThan(1.8);

    const trackedScene = validateScene({
      ...offscreen.scene!,
      tracks: [
        {
          target: "note",
          property: "x",
          keys: [
            { t: 0, value: 1.8 },
            { t: 0.3, value: 1.8 },
          ],
        },
      ],
    });
    expect(trackedScene.ok).toBe(true);
    const tracked = await checkScene(trackedScene.scene!, undefined, { samplesPerSecond: 2 });
    const trackedIssue = tracked.warnings.find(
      (issue) => issue.code === "overlay-offscreen" && issue.target === "note",
    );
    expect(trackedIssue).toBeDefined();
    expect(trackedIssue?.suggestedPatch).toBeUndefined();
  });

  it("verifies the timeline against expectations", async () => {
    const validated = validateExpectations(
      {
        version: 1,
        expectations: [
          { id: "box-visible", type: "visible", target: "box", during: [0, 0.3] },
          { id: "box-stays", type: "staysInFrame", target: "box", during: [0, 0.3] },
          { id: "box-holds", type: "moves", target: "box", axis: "x", minDelta: 0, during: [0, 0.3] },
          { id: "box-hidden", type: "hidden", target: "box", during: [0, 0.3] },
        ],
      },
      scene,
    );
    expect(validated.ok).toBe(true);
    const result = await verifyScene(scene, undefined, validated.expectations!, {
      samplesPerSecond: 2,
      width: 64,
      height: 64,
    });
    expect(result.ok).toBe(false);
    expect(result.samples).toBe(2);
    expect(result.passed).toBe(3);
    expect(result.failed).toBe(1);
    expect(result.results).toHaveLength(4);
    expect(result.results.find((item) => item.id === "box-visible")?.ok).toBe(true);
    const failed = result.results.find((item) => item.id === "box-hidden");
    expect(failed?.ok).toBe(false);
    expect(failed?.hint).toBeDefined();
    expect(failed?.trace[0]).toEqual({ t: 0, present: true, inFrame: true, visible: true });
    expect(result.environment).toBeDefined();
  });

  it("renders a video with a proof sheet and report", async () => {
    const output = path.join(outputDir, "clip.mp4");
    const result = await renderVideo(scene, undefined, {
      output,
      width: 32,
      height: 32,
      samplesPerSecond: 2,
    });
    expect(result.frames).toBe(3);
    expect(result.width).toBe(32);
    expect(result.height).toBe(32);
    expect(result.check.ok).toBe(true);
    expect(statSync(result.output).size).toBe(result.bytes);
    expect(statSync(result.proof).size).toBe(result.proofBytes);
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.proofSha256).toMatch(/^[0-9a-f]{64}$/);

    const report = JSON.parse(readFileSync(result.report, "utf8")) as {
      scene: { width: number; height: number };
      output: { video: { sha256: string } };
    };
    expect(report.scene.width).toBe(32);
    expect(report.scene.height).toBe(32);
    expect(report.output.video.sha256).toBe(result.sha256);
  });
});
