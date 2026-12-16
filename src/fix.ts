import { applyJsonPatch, hashJson, type JsonPatchOperation } from "./patch.js";
import type { Issue, ValidateOptions } from "./validate.js";
import { validateScene } from "./validate.js";
import { validateExpectations } from "./verify.js";

export interface AppliedFix {
  step: number;
  document: "scene" | "expectations";
  code: string;
  path?: string;
  patch: JsonPatchOperation[];
}

export interface FixResult {
  ok: boolean;
  scene: unknown;
  expectations?: unknown;
  applied: AppliedFix[];
  remainingIssues: Issue[];
  sceneChanged: boolean;
  expectationsChanged: boolean;
  beforeSha256: { scene: string; expectations?: string };
  afterSha256: { scene: string; expectations?: string };
}

export interface FixOptions extends ValidateOptions {
  expectations?: unknown;
  maxSteps?: number;
}

interface Candidate {
  document: "scene" | "expectations";
  issue: Issue;
}

function nextCandidate(sceneIssues: Issue[], expectationIssues: Issue[]): Candidate | undefined {
  for (const issue of sceneIssues) {
    if (issue.suggestedPatch && issue.suggestedPatch.length > 0) {
      return { document: "scene", issue };
    }
  }
  for (const issue of expectationIssues) {
    if (issue.suggestedPatch && issue.suggestedPatch.length > 0) {
      return { document: "expectations", issue };
    }
  }
  return undefined;
}

export function fixDocuments(input: unknown, options: FixOptions = {}): FixResult {
  const hasExpectations = Object.hasOwn(options, "expectations") && options.expectations !== undefined;
  const maxSteps = Math.min(Math.max(options.maxSteps ?? 100, 1), 1000);
  const originalScene = hashJson(input);
  const originalExpectations = hasExpectations ? hashJson(options.expectations) : undefined;
  let scene: unknown = input;
  let expectations: unknown = options.expectations;
  const applied: AppliedFix[] = [];
  const seenStates = new Set<string>([`${hashJson(scene)}\0${hasExpectations ? hashJson(expectations) : ""}`]);
  const validateOptions: ValidateOptions = {
    ...(options.sceneDir !== undefined ? { sceneDir: options.sceneDir } : {}),
    ...(options.checkAssets !== undefined ? { checkAssets: options.checkAssets } : {}),
  };

  let sceneIssues: Issue[] = [];
  let expectationIssues: Issue[] = [];
  let sceneValid: ReturnType<typeof validateScene> | undefined;

  for (let step = 0; step < maxSteps; step++) {
    sceneValid = validateScene(scene, validateOptions);
    sceneIssues = sceneValid.issues;
    expectationIssues = [];
    if (hasExpectations && sceneValid.scene) {
      expectationIssues = validateExpectations(expectations, sceneValid.scene).issues;
    }

    const candidate = nextCandidate(sceneIssues, expectationIssues);
    if (!candidate) break;
    if (candidate.document === "expectations" && !hasExpectations) break;

    let patched: unknown;
    try {
      patched = applyJsonPatch(
        candidate.document === "scene" ? scene : expectations,
        candidate.issue.suggestedPatch!,
      );
    } catch {
      break;
    }
    const nextKey = `${candidate.document === "scene" ? hashJson(patched) : hashJson(scene)}\0${
      candidate.document === "scene" ? (hasExpectations ? hashJson(expectations) : "") : hashJson(patched)
    }`;
    if (seenStates.has(nextKey)) break;
    seenStates.add(nextKey);

    if (candidate.document === "scene") scene = patched;
    else expectations = patched;
    applied.push({
      step: applied.length + 1,
      document: candidate.document,
      code: candidate.issue.code,
      ...(candidate.issue.path !== undefined ? { path: candidate.issue.path } : {}),
      patch: candidate.issue.suggestedPatch!,
    });
  }

  sceneValid = validateScene(scene, validateOptions);
  sceneIssues = sceneValid.issues;
  expectationIssues = [];
  if (hasExpectations && sceneValid.scene) {
    expectationIssues = validateExpectations(expectations, sceneValid.scene).issues;
  }
  const remainingIssues = [...sceneIssues, ...expectationIssues];
  const ok = !remainingIssues.some((issue) => issue.severity === "error");
  const afterScene = hashJson(scene);
  const afterExpectations = hasExpectations ? hashJson(expectations) : undefined;

  return {
    ok,
    scene,
    ...(hasExpectations ? { expectations } : {}),
    applied,
    remainingIssues,
    sceneChanged: afterScene !== originalScene,
    expectationsChanged: afterExpectations !== undefined && afterExpectations !== originalExpectations,
    beforeSha256: {
      scene: originalScene,
      ...(originalExpectations !== undefined ? { expectations: originalExpectations } : {}),
    },
    afterSha256: {
      scene: afterScene,
      ...(afterExpectations !== undefined ? { expectations: afterExpectations } : {}),
    },
  };
}
