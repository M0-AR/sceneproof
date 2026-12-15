import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkScene, renderStill, renderVideo } from "../src/renderer.js";
import type { Scene } from "../src/schema.js";
import { validateScene } from "../src/validate.js";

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
