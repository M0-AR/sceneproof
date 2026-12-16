import { closeSync, fsyncSync, openSync, renameSync, unlinkSync, writeSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { applyJsonPatch, hashJson, PatchError, type JsonPatchOperation } from "./patch.js";
import type { Scene } from "./schema.js";
import type { Issue, ValidateOptions } from "./validate.js";
import { validateScene } from "./validate.js";
import { validateExpectations } from "./verify.js";

export const UpdateStepSchema = z.strictObject({
  label: z.string().min(1).max(120).optional(),
  patch: z.array(z.unknown()).min(1).max(1000),
});

export const UpdateStepsSchema = z.array(UpdateStepSchema).min(1).max(100);

export interface UpdateStep {
  label?: string;
  patch: JsonPatchOperation[];
}

export type StepRuntimeChecker = (
  scene: Scene,
  step: { index: number; label?: string },
) => Promise<{ ok: boolean; issues: Issue[] }>;

export interface StepRuntimeResult {
  ok: boolean;
  issues: Issue[];
}

export interface UpdateStepOutcome {
  index: number;
  label?: string;
  ok: boolean;
  patch: JsonPatchOperation[];
  issues: Issue[];
  runtime?: StepRuntimeResult;
}

export interface UpdateTranscript {
  version: 1;
  beforeSha256: string;
  afterSha256: string;
  ok: boolean;
  rolledBack: boolean;
  appliedSteps: number;
  steps: UpdateStepOutcome[];
}

export interface UpdateTransactionResult {
  ok: boolean;
  rolledBack: boolean;
  scene: unknown;
  appliedSteps: number;
  failedStep?: number;
  issues: Issue[];
  steps: UpdateStepOutcome[];
  transcript: UpdateTranscript;
  transcriptSha256: string;
}

export interface UpdateTransactionOptions extends ValidateOptions {
  expectations?: unknown;
  checkStep?: StepRuntimeChecker;
}

function finish(
  ok: boolean,
  rolledBack: boolean,
  scene: unknown,
  beforeSha256: string,
  appliedSteps: number,
  failedStep: number | undefined,
  issues: Issue[],
  steps: UpdateStepOutcome[],
): UpdateTransactionResult {
  const afterSha256 = hashJson(scene);
  const transcript: UpdateTranscript = {
    version: 1,
    beforeSha256,
    afterSha256,
    ok,
    rolledBack,
    appliedSteps,
    steps,
  };
  return {
    ok,
    rolledBack,
    scene,
    appliedSteps,
    ...(failedStep !== undefined ? { failedStep } : {}),
    issues,
    steps,
    transcript,
    transcriptSha256: hashJson(transcript),
  };
}

export async function applyUpdateTransaction(
  input: unknown,
  steps: readonly UpdateStep[],
  options: UpdateTransactionOptions = {},
): Promise<UpdateTransactionResult> {
  const beforeSha256 = hashJson(input);
  const validateOptions: ValidateOptions = {
    ...(options.sceneDir !== undefined ? { sceneDir: options.sceneDir } : {}),
    ...(options.checkAssets !== undefined ? { checkAssets: options.checkAssets } : {}),
  };

  if (!Array.isArray(steps) || steps.length === 0) {
    return finish(false, false, input, beforeSha256, 0, undefined, [
      {
        code: "patch.steps_empty",
        severity: "error",
        message: "At least one update step is required",
        hint: "Pass a JSON Patch array or a list of { label?, patch } steps.",
      },
    ], []);
  }

  const initial = validateScene(input, validateOptions);
  if (!initial.scene) {
    return finish(false, false, input, beforeSha256, 0, undefined, initial.issues, []);
  }
  if (options.expectations !== undefined) {
    const initialExpectations = validateExpectations(options.expectations, initial.scene);
    if (!initialExpectations.ok) {
      return finish(false, false, input, beforeSha256, 0, undefined, initialExpectations.issues, []);
    }
  }

  let current: unknown = applyJsonPatch(input, []);
  const outcomes: UpdateStepOutcome[] = [];
  let appliedSteps = 0;

  for (let index = 0; index < steps.length; index++) {
    const parsedStep = UpdateStepSchema.safeParse(steps[index]);
    if (!parsedStep.success) {
      const issue: Issue = {
        code: "patch.invalid_step",
        severity: "error",
        path: `/steps/${index}`,
        message: `Update step ${index + 1} must have an optional label (1-120 chars) and a non-empty patch array (at most 1000 operations)`,
        hint: "Pass { label?, patch: [...] } steps.",
      };
      outcomes.push({ index, ok: false, patch: [], issues: [issue] });
      return finish(false, true, input, beforeSha256, appliedSteps, index, [issue], outcomes);
    }
    const step = parsedStep.data;
    const labelPart = step.label !== undefined ? { label: step.label } : {};
    const baseOutcome = { index, ...labelPart, patch: step.patch as JsonPatchOperation[] };
    let candidate: unknown;
    try {
      candidate = applyJsonPatch(current, step.patch as JsonPatchOperation[]);
    } catch (error) {
      const issue: Issue =
        error instanceof PatchError
          ? {
              code: `patch.${error.code}`,
              severity: "error",
              path: error.path,
              message: error.message,
            }
          : {
              code: "patch.failed",
              severity: "error",
              message: error instanceof Error ? error.message : String(error),
            };
      const outcome: UpdateStepOutcome = { ...baseOutcome, ok: false, issues: [issue] };
      outcomes.push(outcome);
      return finish(false, true, input, beforeSha256, appliedSteps, index, [issue], outcomes);
    }

    const validation = validateScene(candidate, validateOptions);
    const issues: Issue[] = [...validation.issues];
    let staticOk = validation.ok;
    if (validation.scene && options.expectations !== undefined) {
      const expectationsCheck = validateExpectations(options.expectations, validation.scene);
      issues.push(...expectationsCheck.issues);
      if (!expectationsCheck.ok) staticOk = false;
    }

    let runtime: StepRuntimeResult | undefined;
    if (staticOk && validation.scene && options.checkStep) {
      try {
        runtime = await options.checkStep(validation.scene, { index, ...labelPart });
      } catch (error) {
        const runtimeIssue: Issue = {
          code: "patch.runtime_check_failed",
          severity: "error",
          message: `Runtime check failed for step ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
          hint: "Fix the browser/runtime failure, then retry the transaction; no changes were committed.",
        };
        runtime = { ok: false, issues: [runtimeIssue] };
      }
      issues.push(...runtime.issues);
    }

    const ok = staticOk && (runtime === undefined || runtime.ok);
    const outcome: UpdateStepOutcome = {
      ...baseOutcome,
      ok,
      issues,
      ...(runtime !== undefined ? { runtime } : {}),
    };
    outcomes.push(outcome);

    if (!ok) {
      return finish(false, true, input, beforeSha256, appliedSteps, index, issues, outcomes);
    }
    current = candidate;
    appliedSteps++;
  }

  return finish(true, false, current, beforeSha256, appliedSteps, undefined, [], outcomes);
}

export function atomicWriteFile(filePath: string, content: string): void {
  const directory = path.dirname(filePath);
  const temp = path.join(directory, `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}`);
  const fd = openSync(temp, "wx", 0o600);
  try {
    writeSync(fd, content, null, "utf8");
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    try {
      unlinkSync(temp);
    } catch {
      void 0;
    }
    throw error;
  }
  closeSync(fd);
  try {
    renameSync(temp, filePath);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      void 0;
    }
    throw error;
  }
}
