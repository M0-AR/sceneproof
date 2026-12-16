import { describe, expect, it } from "vitest";
import { applyUpdateTransaction, type UpdateStep } from "../src/transaction.js";

const base = {
  duration: 2,
  entities: [{ type: "mesh", id: "hero", geometry: { type: "sphere" }, material: "m" }],
  materials: { m: {} },
};

describe("applyUpdateTransaction", () => {
  it("applies steps to a copy and hashes a stable transcript", async () => {
    const steps: UpdateStep[] = [
      { label: "rename", patch: [{ op: "replace", path: "/entities/0/id", value: "star" }] },
      { label: "extend", patch: [{ op: "replace", path: "/duration", value: 4 }] },
    ];
    const first = await applyUpdateTransaction(base, steps);
    const second = await applyUpdateTransaction(base, steps);
    expect(first.ok).toBe(true);
    expect(first.rolledBack).toBe(false);
    expect(first.appliedSteps).toBe(2);
    expect(first.scene).toEqual({ ...base, entities: [{ ...base.entities[0], id: "star" }], duration: 4 });
    expect(first.transcriptSha256).toBe(second.transcriptSha256);
    expect(first.transcript.beforeSha256).not.toBe(first.transcript.afterSha256);
    expect(base.entities[0]!.id).toBe("hero");
  });

  it("rolls back earlier steps when a later step fails validation or a runtime check", async () => {
    const steps: UpdateStep[] = [
      { patch: [{ op: "replace", path: "/duration", value: 3 }] },
      { patch: [{ op: "replace", path: "/duration", value: -1 }] },
    ];
    const failed = await applyUpdateTransaction(base, steps);
    expect(failed.ok).toBe(false);
    expect(failed.rolledBack).toBe(true);
    expect(failed.failedStep).toBe(1);
    expect(failed.appliedSteps).toBe(1);
    expect(failed.scene).toEqual(base);
    expect(failed.transcript.steps).toHaveLength(2);

    const runtime = await applyUpdateTransaction(
      base,
      [{ patch: [{ op: "replace", path: "/duration", value: 3 }] }],
      {
        checkStep: async () => ({
          ok: false,
          issues: [{ code: "overlay-offscreen", severity: "warning", message: "offscreen" }],
        }),
      },
    );
    expect(runtime.ok).toBe(false);
    expect(runtime.rolledBack).toBe(true);
    expect(runtime.scene).toEqual(base);
    expect(runtime.steps[0]!.runtime).toEqual({
      ok: false,
      issues: [{ code: "overlay-offscreen", severity: "warning", message: "offscreen" }],
    });
  });

  it("rolls back when a runtime checker throws", async () => {
    const result = await applyUpdateTransaction(
      base,
      [{ patch: [{ op: "replace", path: "/duration", value: 3 }] }],
      {
        checkStep: async () => {
          throw new Error("browser unavailable");
        },
      },
    );
    expect(result.ok).toBe(false);
    expect(result.rolledBack).toBe(true);
    expect(result.scene).toEqual(base);
    expect(result.steps[0]!.issues).toEqual([
      expect.objectContaining({ code: "patch.runtime_check_failed", severity: "error" }),
    ]);
  });

  it("rejects malformed update steps atomically", async () => {
    const result = await applyUpdateTransaction(base, [
      { patch: [{ op: "replace", path: "/duration", value: 3 }], label: 42 } as unknown as UpdateStep,
    ]);
    expect(result.ok).toBe(false);
    expect(result.rolledBack).toBe(true);
    expect(result.scene).toEqual(base);
    expect(result.steps[0]!.issues[0]!.code).toBe("patch.invalid_step");
  });

  it("fails atomically when a patch operation is malformed", async () => {
    const result = await applyUpdateTransaction(base, [
      { patch: [{ op: "replace", path: "/entities/99/id", value: "x" }] },
    ]);
    expect(result.ok).toBe(false);
    expect(result.rolledBack).toBe(true);
    expect(result.steps[0]!.issues[0]!.code).toMatch(/^patch\./);
    expect(result.scene).toEqual(base);
  });
});
