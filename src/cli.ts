#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { hashFileSha256, verifyArtifactManifest } from "./artifact.js";
import { parseCaptionFile, cuesToCaptions, toSrt, toVtt } from "./captions.js";
import { fixDocuments } from "./fix.js";
import { runMcpServer } from "./mcp.js";
import { JsonPatchSchema } from "./patch.js";
import { packageVersion } from "./paths.js";
import {
  CheckFailure,
  checkScene,
  exportScene,
  renderStill,
  renderVideo,
  verifyScene,
  type ExportProgress,
  type RenderProgress,
} from "./renderer.js";
import { sceneJsonSchema, type Scene } from "./schema.js";
import { startSceneServer } from "./server.js";
import { summarizeScene } from "./summary.js";
import {
  applyUpdateTransaction,
  atomicWriteFile,
  UpdateStepsSchema,
  type UpdateStep,
} from "./transaction.js";
import { formatIssue, loadSceneFile, validateScene, type Issue } from "./validate.js";
import {
  loadExpectationsFile,
  type ExpectationResult,
  type ExpectationTracePoint,
} from "./verify.js";

class UsageError extends Error {}

const PARSE_OPTIONS = {
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  json: { type: "boolean" },
  strict: { type: "boolean" },
  trace: { type: "boolean" },
  "keep-frames": { type: "boolean" },
  output: { type: "string", short: "o" },
  out: { type: "string" },
  expect: { type: "string" },
  time: { type: "string", short: "t" },
  width: { type: "string" },
  height: { type: "string" },
  "samples-per-second": { type: "string" },
  port: { type: "string" },
  patch: { type: "string" },
  "dry-run": { type: "boolean" },
  "max-rounds": { type: "string" },
  mode: { type: "string" },
  from: { type: "string" },
} as const;

const USAGE = `SceneProof ${packageVersion()} - agent-native 3D motion rendering

Usage:
  sceneproof validate <scene.json> [--json]
  sceneproof check <scene.json> [--json] [--strict] [--samples-per-second N] [--width N --height N]
  sceneproof verify <scene.json> --expect <expectations.json> [--json] [--trace] [--samples-per-second N] [--width N --height N]
  sceneproof still <scene.json> --output <image.png> [--time S] [--width N --height N] [--json]
  sceneproof render <scene.json> --output <video.mp4> [--strict] [--keep-frames] [--samples-per-second N] [--width N --height N] [--json]
  sceneproof export <scene.json> --out <dir> [--mode stills|videos] [--time S] [--strict] [--samples-per-second N] [--json]
  sceneproof patch <scene.json> --patch <patch.json> [--output <file>] [--dry-run] [--strict] [--json]
  sceneproof fix <scene.json> [--output <file>] [--expect <expectations.json>] [--max-rounds N] [--dry-run] [--json]
  sceneproof captions <scene.json> --output <captions.srt|captions.vtt> [--json]
  sceneproof verify-artifact <manifest.json> [--json]
  sceneproof preview <scene.json> [--port N] [--json]
  sceneproof schema [--out <file.json>]
  sceneproof mcp
  sceneproof --help | --version

Options:
  -o, --output <path>        Output file for still, render, patch, fix, or captions
  -t, --time <seconds>       Still timestamp or stills-export timestamp (default 0 for still, midpoint for export)
      --out <dir>            Output directory for export (also used by schema)
      --patch <file>         JSON Patch or update-steps file for patch
      --mode <mode>          Export mode: stills (default) or videos
      --dry-run              Validate/apply patch or fix without writing files
      --max-rounds N         Maximum automatic fix rounds (default 100)
      --from <file>          Caption source file for captions import
      --expect <file>        Expectations JSON file for verify
      --width, --height N    Even output dimensions, 16-4096 (provide both)
      --samples-per-second N Timeline checks per second, 0.25-30 (default 4)
      --strict               Treat runtime check warnings as failures
      --trace                Print per-sample traces for passing expectations (verify)
      --keep-frames          Keep rendered PNG frames next to the video
      --json                 Machine-readable JSON on stdout
      --out <file>           Write the JSON Schema to a file (schema command)
      --port N               Preview port, 0 chooses a free port (default 0)
  -h, --help                 Show this help
  -v, --version              Show the version

Commands:
  validate   Check JSON syntax, schema, references, tracks, and model assets
  check      Mount in headless Chromium and sample the timeline for visibility warnings
  verify     Sample the timeline and check brief expectations, with expected vs actual and trace
  still      Render one PNG frame
  render     Render PNG frames, encode H.264 MP4, and write proof sheet + report
  preview    Serve an interactive browser preview
  schema     Print the scene JSON Schema (draft 2020-12, input form)
  mcp        Run the Model Context Protocol server over stdio

Examples:
  sceneproof validate examples/launch.json
  sceneproof check examples/launch.json --strict
  sceneproof verify examples/launch.json --expect examples/launch.expect.json
  sceneproof still examples/launch.json --time 2.5 -o out/launch.png
  sceneproof render examples/launch.json -o out/launch.mp4 --strict
  sceneproof export examples/launch.json --out out/exports
  sceneproof patch examples/launch.json --patch edits.json -o examples/launch.patched.json
  sceneproof fix broken.json -o fixed.json
  sceneproof captions examples/launch.json -o out/launch.vtt
  sceneproof preview examples/launch.json
`;

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatRuntimeIssue(issue: Issue): string {
  const range =
    issue.time === undefined
      ? ""
      : issue.until !== undefined && Math.abs(issue.until - issue.time) > 1e-6
        ? ` @ ${issue.time.toFixed(2)}-${issue.until.toFixed(2)}s`
        : ` @ ${issue.time.toFixed(2)}s`;
  const target = issue.target ? ` (${issue.target})` : "";
  const location = issue.path ? ` at ${issue.path}` : "";
  const hint = issue.hint ? `\n    hint: ${issue.hint}` : "";
  return `${issue.severity.toUpperCase()} [${issue.code}]${range}${target}${location}: ${issue.message}${hint}`;
}

function issueCounts(issues: Issue[]): string {
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.length - errors;
  return `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`;
}

function printStaticIssues(issues: Issue[], heading: string): void {
  for (const issue of issues) console.log(formatIssue(issue));
  console.log(`${heading}: ${issueCounts(issues)}`);
}

function parseInteger(raw: string, label: string): number {
  if (!/^\d+$/.test(raw.trim())) throw new UsageError(`${label} must be an integer`);
  return Number(raw.trim());
}

function parseDimensions(values: { width?: string; height?: string }): { width?: number; height?: number } {
  if ((values.width === undefined) !== (values.height === undefined)) {
    throw new UsageError("--width and --height must be provided together");
  }
  if (values.width === undefined || values.height === undefined) return {};
  const width = parseInteger(values.width, "--width");
  const height = parseInteger(values.height, "--height");
  if (width < 16 || width > 4096 || width % 2 !== 0) {
    throw new UsageError("--width must be an even integer between 16 and 4096");
  }
  if (height < 16 || height > 4096 || height % 2 !== 0) {
    throw new UsageError("--height must be an even integer between 16 and 4096");
  }
  return { width, height };
}

function parseSamples(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value) || value < 0.25 || value > 30) {
    throw new UsageError("--samples-per-second must be a number between 0.25 and 30");
  }
  return value;
}

function parseTime(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value) || value < 0) {
    throw new UsageError("--time must be a non-negative number of seconds");
  }
  return value;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return 0;
  const value = parseInteger(raw, "--port");
  if (value < 0 || value > 65535) throw new UsageError("--port must be an integer between 0 and 65535");
  return value;
}

function requireOutput(values: { output?: string }): string {
  if (values.output === undefined || values.output.trim() === "") {
    throw new UsageError("--output is required for this command");
  }
  return values.output;
}

function scenePathFrom(rest: string[], command: string): string {
  if (rest.length !== 1) throw new UsageError(`"${command}" expects exactly one scene file path`);
  return rest[0]!;
}

function printSceneSummary(scene: Scene): void {
  const summary = summarizeScene(scene);
  console.log(
    `  ${summary.width}x${summary.height}, ${summary.fps} fps, ${summary.duration}s (${summary.frames} frames), ${summary.entities} entities, ${summary.overlays} overlays, ${summary.tracks} tracks, ${summary.materials} materials`,
  );
}

function printValidationFailure(
  loaded: ReturnType<typeof loadSceneFile>,
  json: boolean,
  phase = "validate",
): void {
  if (json) {
    printJson({
      ok: false,
      phase,
      file: loaded.file,
      issues: loaded.issues,
    });
  } else {
    printStaticIssues(loaded.issues, "Invalid");
    if (loaded.file) console.log(`File: ${loaded.file}`);
  }
}

async function commandValidate(
  rest: string[],
  values: { json?: boolean },
): Promise<number> {
  const file = scenePathFrom(rest, "validate");
  const loaded = loadSceneFile(file, { checkAssets: true });
  const json = Boolean(values.json);
  if (json) {
    printJson({
      ok: loaded.ok,
      ...(loaded.file ? { file: loaded.file } : {}),
      ...(loaded.scene ? { summary: summarizeScene(loaded.scene) } : {}),
      issues: loaded.issues,
    });
    return loaded.ok ? 0 : 1;
  }
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, false);
    return 1;
  }
  console.log(`Valid: ${loaded.file}`);
  printSceneSummary(loaded.scene);
  console.log("  issues: none");
  return 0;
}

async function commandCheck(
  rest: string[],
  values: { json?: boolean; strict?: boolean; width?: string; height?: string; "samples-per-second"?: string },
): Promise<number> {
  const file = scenePathFrom(rest, "check");
  const dims = parseDimensions(values);
  const samplesPerSecond = parseSamples(values["samples-per-second"], 4);
  const strict = Boolean(values.strict);
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const result = await checkScene(loaded.scene, loaded.sceneDir, {
    ...dims,
    strict,
    samplesPerSecond,
  });
  const summary = summarizeScene(loaded.scene);
  const count = result.warnings.length;
  if (json) {
    printJson({
      ok: result.ok,
      phase: "runtime",
      file: loaded.file,
      strict: result.strict,
      samples: result.samples,
      summary,
      warnings: result.warnings,
      environment: result.environment,
    });
  } else {
    if (result.ok) {
      console.log(
        `Check passed: ${result.samples} samples across ${summary.duration}s, ${count} warning${count === 1 ? "" : "s"}.`,
      );
      if (count > 0) console.log("Warnings (non-strict):");
      for (const issue of result.warnings) console.log(formatRuntimeIssue(issue));
    } else {
      console.log(`Check failed (strict): ${result.samples} samples, ${count} warning${count === 1 ? "" : "s"}.`);
      for (const issue of result.warnings) console.log(formatRuntimeIssue(issue));
    }
  }
  return result.ok ? 0 : 1;
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function formatTracePoint(point: ExpectationTracePoint): string {
  const time = `${formatNumber(point.t)}s`;
  if ("value" in point) return `${time} ${formatNumber(point.value)}`;
  if ("first" in point) {
    return `${time} first=${point.first ? "visible" : "hidden"} then=${point.then ? "visible" : "hidden"}`;
  }
  if (!point.present) return `${time} hidden`;
  if (!point.inFrame) return `${time} out of frame`;
  return `${time} visible`;
}

function printTrace(trace: ExpectationTracePoint[]): void {
  if (trace.length === 0) return;
  console.log("  trace:");
  for (const point of trace) console.log(`    ${formatTracePoint(point)}`);
}

function printExpectationResults(results: ExpectationResult[], showTrace: boolean): void {
  for (const result of results) {
    if (result.ok) {
      console.log(`PASS ${result.id} [${result.type}] ${result.expected} — ${result.actual}`);
      if (showTrace) printTrace(result.trace);
      continue;
    }
    console.log(`FAIL ${result.id} [${result.type}]`);
    console.log(`  expected: ${result.expected}`);
    console.log(`  actual: ${result.actual}`);
    if (result.hint) console.log(`  hint: ${result.hint}`);
    printTrace(result.trace);
  }
}

async function commandVerify(
  rest: string[],
  values: {
    json?: boolean;
    trace?: boolean;
    expect?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
  },
): Promise<number> {
  const file = scenePathFrom(rest, "verify");
  if (values.expect === undefined || values.expect.trim() === "") {
    throw new UsageError("--expect is required for this command");
  }
  const dims = parseDimensions(values);
  const samplesPerSecond = parseSamples(values["samples-per-second"], 4);
  const json = Boolean(values.json);
  const trace = Boolean(values.trace);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const expectations = loadExpectationsFile(values.expect, loaded.scene);
  if (!expectations.ok || !expectations.expectations) {
    if (json) {
      printJson({
        ok: false,
        phase: "expectations",
        file: loaded.file,
        expectationsFile: expectations.file,
        issues: expectations.issues,
      });
    } else {
      printStaticIssues(expectations.issues, "Invalid expectations");
      if (expectations.file) console.log(`File: ${expectations.file}`);
    }
    return 1;
  }
  const result = await verifyScene(loaded.scene, loaded.sceneDir, expectations.expectations, {
    ...dims,
    samplesPerSecond,
  });
  const summary = summarizeScene(loaded.scene);
  if (json) {
    printJson({
      ok: result.ok,
      phase: "verify",
      file: loaded.file,
      expectationsFile: expectations.file,
      samples: result.samples,
      passed: result.passed,
      failed: result.failed,
      summary,
      results: result.results,
      environment: result.environment,
    });
  } else {
    const total = result.passed + result.failed;
    console.log(
      result.ok
        ? `Verify passed: ${total} expectation${total === 1 ? "" : "s"} across ${result.samples} samples (0 failed).`
        : `Verify failed: ${result.failed} of ${total} expectation${total === 1 ? "" : "s"} failed across ${result.samples} samples.`,
    );
    printExpectationResults(result.results, trace);
  }
  return result.ok ? 0 : 1;
}

async function commandStill(
  rest: string[],
  values: { json?: boolean; output?: string; time?: string; width?: string; height?: string },
): Promise<number> {
  const file = scenePathFrom(rest, "still");
  const output = requireOutput(values);
  const dims = parseDimensions(values);
  const time = parseTime(values.time);
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  if (time !== undefined && time > loaded.scene.duration) {
    throw new Error(`--time must be between 0 and ${loaded.scene.duration}s`);
  }
  const result = await renderStill(loaded.scene, loaded.sceneDir, {
    output,
    ...dims,
    ...(time === undefined ? {} : { time }),
  });
  if (json) {
    printJson(result);
  } else {
    console.log(`Still: ${result.output}`);
    console.log(
      `  ${result.width}x${result.height} at ${result.time}s, ${formatBytes(result.bytes)}`,
    );
    console.log(`  sha256: ${result.sha256}`);
    console.log(`  renderer: ${result.environment.runtime.renderer}`);
  }
  return 0;
}

function makeProgressPrinter(enabled: boolean): (progress: RenderProgress) => void {
  let nextPercent = 10;
  return (progress) => {
    if (!enabled) return;
    if (progress.phase === "check") {
      process.stderr.write("Checking scene in headless Chromium...\n");
    } else if (progress.phase === "render") {
      const frame = progress.frame ?? 0;
      const total = progress.totalFrames ?? 1;
      const percent = Math.floor((frame / total) * 100);
      if (frame === 1 || frame === total || percent >= nextPercent) {
        process.stderr.write(`Rendering frame ${frame}/${total} (${percent}%)\n`);
        nextPercent = Math.floor(percent / 10) * 10 + 10;
      }
    } else if (progress.phase === "encode") {
      process.stderr.write("Encoding H.264 MP4 with FFmpeg...\n");
    } else if (progress.phase === "proof") {
      process.stderr.write("Building 6-frame proof sheet...\n");
    }
  };
}

async function commandRender(
  rest: string[],
  values: {
    json?: boolean;
    strict?: boolean;
    "keep-frames"?: boolean;
    output?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
  },
): Promise<number> {
  const file = scenePathFrom(rest, "render");
  const output = requireOutput(values);
  const dims = parseDimensions(values);
  const samplesPerSecond = parseSamples(values["samples-per-second"], 4);
  const strict = Boolean(values.strict);
  const keepFrames = Boolean(values["keep-frames"]);
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const result = await renderVideo(loaded.scene, loaded.sceneDir, {
    output,
    ...dims,
    strict,
    keepFrames,
    samplesPerSecond,
    onProgress: makeProgressPrinter(!json),
  });
  if (json) {
    printJson(result);
  } else {
    const count = result.check.warnings.length;
    for (const issue of result.check.warnings) console.error(formatRuntimeIssue(issue));
    console.log(`Video: ${result.output}`);
    console.log(
      `  ${result.width}x${result.height}, ${result.fps} fps, ${result.duration}s, ${result.frames} frames, ${formatBytes(result.bytes)}`,
    );
    console.log(`  sha256: ${result.sha256}`);
    console.log(`Proof sheet: ${result.proof}`);
    console.log(`  ${formatBytes(result.proofBytes)}, sha256: ${result.proofSha256}`);
    console.log(`Report: ${result.report}`);
    if (result.framesKept) console.log(`Frames kept: ${result.framesKept}`);
    console.log(
      `Checks: ${result.check.samples} samples, ${count} warning${count === 1 ? "" : "s"}${strict ? " (strict)" : ""}`,
    );
  }
  return 0;
}

async function readJsonFile(filePath: string, label: string): Promise<unknown> {
  const absolute = path.resolve(filePath);
  let text: string;
  try {
    text = await readFile(absolute, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${label} file: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function commandPatch(
  rest: string[],
  values: {
    json?: boolean;
    strict?: boolean;
    "dry-run"?: boolean;
    output?: string;
    patch?: string;
    "samples-per-second"?: string;
  },
): Promise<number> {
  const file = scenePathFrom(rest, "patch");
  if (values.patch === undefined || values.patch.trim() === "") {
    throw new UsageError("--patch is required for this command");
  }
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (loaded.raw === undefined) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const rawPatch = await readJsonFile(values.patch, "Patch");
  let steps: UpdateStep[];
  const direct = JsonPatchSchema.safeParse(rawPatch);
  if (direct.success) {
    steps = [{ patch: direct.data }];
  } else {
    const parsedSteps = UpdateStepsSchema.safeParse(rawPatch);
    if (!parsedSteps.success) {
      throw new Error(`Invalid patch file: ${parsedSteps.error.issues[0]?.message ?? "expected a JSON Patch array or update-steps list"}`);
    }
    steps = parsedSteps.data as UpdateStep[];
  }
  const samplesPerSecond = parseSamples(values["samples-per-second"], 4);
  const strict = Boolean(values.strict);
  const result = await applyUpdateTransaction(loaded.raw, steps, {
    sceneDir: loaded.sceneDir,
    checkAssets: true,
    ...(strict
      ? {
          checkStep: async (scene: Scene) => {
            const runtime = await checkScene(scene, loaded.sceneDir, {
              strict: true,
              samplesPerSecond,
            });
            return { ok: runtime.ok, issues: runtime.warnings };
          },
        }
      : {}),
  });
  const outputPath = values.output !== undefined ? path.resolve(values.output) : path.resolve(file);
  let written: string | undefined;
  if (result.ok && !values["dry-run"]) {
    await mkdir(path.dirname(outputPath), { recursive: true });
    atomicWriteFile(outputPath, `${JSON.stringify(result.scene, null, 2)}\n`);
    written = outputPath;
  }
  if (json) {
    printJson({
      ok: result.ok,
      phase: "patch",
      file: loaded.file,
      output: outputPath,
      written: written ?? null,
      dryRun: Boolean(values["dry-run"]),
      rolledBack: result.rolledBack,
      appliedSteps: result.appliedSteps,
      ...(result.failedStep !== undefined ? { failedStep: result.failedStep } : {}),
      issues: result.issues,
      transcript: result.transcript,
      transcriptSha256: result.transcriptSha256,
      scene: result.scene,
    });
  } else {
    if (result.ok) {
      console.log(
        `Patch applied: ${result.appliedSteps} step${result.appliedSteps === 1 ? "" : "s"}${values["dry-run"] ? " (dry run)" : ""}.`,
      );
      if (written) console.log(`Wrote: ${written}`);
      console.log(`before: ${result.transcript.beforeSha256}`);
      console.log(`after:  ${result.transcript.afterSha256}`);
    } else {
      console.log(`Patch failed${result.rolledBack ? " and rolled back" : ""} at step ${(result.failedStep ?? 0) + 1}:`);
      for (const issue of result.issues) console.log(formatRuntimeIssue(issue));
    }
  }
  return result.ok ? 0 : 1;
}

async function commandFix(
  rest: string[],
  values: {
    json?: boolean;
    "dry-run"?: boolean;
    output?: string;
    expect?: string;
    "max-rounds"?: string;
  },
): Promise<number> {
  const file = scenePathFrom(rest, "fix");
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (loaded.raw === undefined) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const expectations = values.expect !== undefined ? await readJsonFile(values.expect, "Expectations") : undefined;
  const maxSteps = values["max-rounds"] !== undefined ? parseInteger(values["max-rounds"], "--max-rounds") : undefined;
  const result = fixDocuments(loaded.raw, {
    sceneDir: loaded.sceneDir,
    checkAssets: true,
    ...(expectations !== undefined ? { expectations } : {}),
    ...(maxSteps !== undefined ? { maxSteps } : {}),
  });
  const outputPath = values.output !== undefined ? path.resolve(values.output) : undefined;
  let written: string | undefined;
  if (result.ok && result.sceneChanged && outputPath !== undefined && !values["dry-run"]) {
    await mkdir(path.dirname(outputPath), { recursive: true });
    atomicWriteFile(outputPath, `${JSON.stringify(result.scene, null, 2)}\n`);
    written = outputPath;
  }
  if (json) {
    printJson({
      ...result,
      phase: "fix",
      file: loaded.file,
      ...(outputPath !== undefined ? { output: outputPath } : {}),
      written: written ?? null,
      dryRun: Boolean(values["dry-run"]),
    });
  } else {
    if (result.applied.length === 0) console.log("No automatic fixes available.");
    else console.log(`Applied ${result.applied.length} automatic fix${result.applied.length === 1 ? "" : "es"}:`);
    for (const step of result.applied) {
      console.log(`  ${step.step}. [${step.code}] ${step.document}${step.path ? ` ${step.path}` : ""}`);
    }
    const errors = result.remainingIssues.filter((issue) => issue.severity === "error").length;
    const warnings = result.remainingIssues.length - errors;
    if (result.ok) console.log("Fix passed: 0 errors remaining.");
    else {
      console.log(`Fix incomplete: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"} remaining.`);
      for (const issue of result.remainingIssues.slice(0, 20)) console.log(formatRuntimeIssue(issue));
    }
    if (written) console.log(`Wrote: ${written}`);
    else if (!result.sceneChanged) console.log("Scene unchanged.");
    else if (result.ok && outputPath === undefined) console.log("Pass --output <file> to write the fixed scene.");
    else if (values["dry-run"]) console.log("Dry run: no files written.");
  }
  return result.ok ? 0 : 1;
}

function makeExportProgressPrinter(enabled: boolean): (progress: ExportProgress) => void {
  return (progress) => {
    if (!enabled) return;
    if (progress.phase === "done") {
      process.stderr.write(`Preset ${progress.preset}: done\n`);
    } else if (progress.phase === "render") {
      const frame = progress.frame ?? 0;
      const total = progress.totalFrames ?? 1;
      if (frame === 1 || frame === total || frame % Math.max(1, Math.ceil(total / 10)) === 0) {
        process.stderr.write(`Preset ${progress.preset}: frame ${frame}/${total}\n`);
      }
    } else {
      process.stderr.write(`Preset ${progress.preset}: ${progress.phase}\n`);
    }
  };
}

async function commandExport(
  rest: string[],
  values: {
    json?: boolean;
    strict?: boolean;
    out?: string;
    output?: string;
    mode?: string;
    time?: string;
    "samples-per-second"?: string;
  },
): Promise<number> {
  const file = scenePathFrom(rest, "export");
  const outputDir = values.out ?? values.output;
  if (outputDir === undefined || outputDir.trim() === "") {
    throw new UsageError("--out <dir> is required for this command");
  }
  const modeRaw = values.mode ?? "stills";
  if (modeRaw !== "stills" && modeRaw !== "videos") {
    throw new UsageError("--mode must be stills or videos");
  }
  const mode: "stills" | "videos" = modeRaw;
  const time = parseTime(values.time);
  const strict = Boolean(values.strict);
  const samplesPerSecond = parseSamples(values["samples-per-second"], 4);
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const result = await exportScene(loaded.scene, loaded.sceneDir, {
    outputDir: path.resolve(outputDir),
    mode,
    strict,
    samplesPerSecond,
    ...(time !== undefined ? { time } : {}),
    onProgress: makeExportProgressPrinter(!json),
  });
  if (json) {
    printJson({ ...result, file: loaded.file });
  } else {
    for (const issue of result.check.warnings) console.error(formatRuntimeIssue(issue));
    console.log(`Export: ${result.outputDir} (${result.mode}, ${result.presets.length} preset${result.presets.length === 1 ? "" : "s"})`);
    for (const preset of result.presets) {
      console.log(
        `  ${preset.id} [${preset.kind}] ${preset.width}x${preset.height}${preset.kind === "video" ? ` @ ${preset.fps} fps` : ""}: ${preset.output}`,
      );
      console.log(`    bytes: ${formatBytes(preset.bytes)}, sha256: ${preset.sha256}`);
      console.log(`    report: ${preset.report}`);
      if (preset.proof) console.log(`    proof: ${preset.proof} (sha256: ${preset.proofSha256})`);
    }
    if (result.captions) {
      console.log(`Captions: ${result.captions.srt}`);
      console.log(`          ${result.captions.vtt}`);
    }
    console.log(`Manifest: ${result.manifest}`);
    console.log(`  sha256: ${result.manifestSha256}`);
    console.log(
      `Checks: ${result.check.samples} samples, ${result.check.warnings.length} warning${result.check.warnings.length === 1 ? "" : "s"}${strict ? " (strict)" : ""}`,
    );
  }
  return result.ok ? 0 : 1;
}

async function commandCaptions(
  rest: string[],
  values: { json?: boolean; output?: string; from?: string },
): Promise<number> {
  const file = scenePathFrom(rest, "captions");
  const output = requireOutput(values);
  const outExt = path.extname(output).toLowerCase();
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (loaded.raw === undefined) {
    printValidationFailure(loaded, json);
    return 1;
  }
  if (values.from !== undefined) {
    if (outExt !== ".json") {
      throw new UsageError("--output must end with .json when importing captions with --from");
    }
    const sourceExt = path.extname(values.from).toLowerCase();
    if (sourceExt !== ".srt" && sourceExt !== ".vtt") {
      throw new UsageError("--from must point to a .srt or .vtt file");
    }
    const text = await readFile(path.resolve(values.from), "utf8");
    const parsed = parseCaptionFile(text, sourceExt === ".vtt" ? "vtt" : "srt");
    const imported = cuesToCaptions(parsed);
    if (imported.length === 0) throw new Error("Caption file contains no cues");
    const raw = loaded.raw as Record<string, unknown>;
    const candidate = { ...raw, captions: imported };
    const validated = validateScene(candidate, { sceneDir: loaded.sceneDir, checkAssets: true });
    if (!validated.ok || !validated.scene) {
      if (json) {
        printJson({ ok: false, phase: "captions", file: loaded.file, issues: validated.issues });
      } else {
        printStaticIssues(validated.issues, "Invalid captions");
      }
      return 1;
    }
    const absolute = path.resolve(output);
    await mkdir(path.dirname(absolute), { recursive: true });
    const content = `${JSON.stringify(validated.scene, null, 2)}\n`;
    await writeFile(absolute, content, "utf8");
    const result = {
      ok: true,
      phase: "captions-import",
      file: loaded.file,
      from: path.resolve(values.from),
      output: absolute,
      format: sourceExt.slice(1),
      cues: imported.length,
      sha256: await hashFileSha256(absolute),
    };
    if (json) printJson(result);
    else {
      console.log(`Imported ${result.cues} cue${result.cues === 1 ? "" : "s"} from ${result.from}`);
      console.log(`Scene: ${result.output}`);
    }
    return 0;
  }
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  if (outExt !== ".srt" && outExt !== ".vtt") {
    throw new UsageError("--output must end with .srt or .vtt");
  }
  const captions = loaded.scene.captions;
  if (captions.length === 0) {
    throw new Error("Scene has no captions; add captions or import an SRT/VTT file with --from.");
  }
  const absolute = path.resolve(output);
  await mkdir(path.dirname(absolute), { recursive: true });
  const content = outExt === ".srt" ? toSrt(captions) : toVtt(captions);
  await writeFile(absolute, content, "utf8");
  const bytes = Buffer.byteLength(content, "utf8");
  const result = {
    ok: true,
    output: absolute,
    format: outExt.slice(1),
    cues: captions.length,
    bytes,
    sha256: await hashFileSha256(absolute),
  };
  if (json) printJson(result);
  else {
    console.log(`Captions: ${result.output}`);
    console.log(`  ${result.cues} cue${result.cues === 1 ? "" : "s"}, ${formatBytes(result.bytes)}, sha256: ${result.sha256}`);
  }
  return 0;
}

async function commandVerifyArtifact(
  rest: string[],
  values: { json?: boolean },
): Promise<number> {
  if (rest.length !== 1) throw new UsageError('"verify-artifact" expects exactly one manifest file path');
  const result = verifyArtifactManifest(rest[0]!);
  if (values.json) {
    printJson(result);
  } else if (result.ok) {
    console.log(`Artifact manifest valid: ${result.manifestPath}`);
    console.log(`  ${result.checkedSubjects} subject${result.checkedSubjects === 1 ? "" : "s"} verified.`);
  } else {
    console.log(`Artifact manifest invalid: ${result.manifestPath}`);
    for (const issue of result.issues) {
      console.log(`${issue.severity.toUpperCase()} [${issue.code}]${issue.subject ? ` (${issue.subject})` : ""}: ${issue.message}`);
    }
  }
  return result.ok ? 0 : 1;
}

async function commandPreview(
  rest: string[],
  values: { json?: boolean; port?: string },
): Promise<number> {
  const file = scenePathFrom(rest, "preview");
  const port = parsePort(values.port);
  const json = Boolean(values.json);
  const loaded = loadSceneFile(file, { checkAssets: true });
  if (!loaded.ok || !loaded.scene) {
    printValidationFailure(loaded, json);
    return 1;
  }
  const server = await startSceneServer({
    scene: loaded.scene,
    sceneDir: loaded.sceneDir,
    preview: true,
    port,
  });
  if (json) {
    printJson({ ok: true, file: loaded.file, url: server.url, port: server.port });
  } else {
    console.log(`Previewing ${loaded.file}`);
    console.log(`  ${server.url}`);
    console.log("  Press Ctrl+C to stop.");
  }
  await new Promise<void>((resolve) => {
    const stop = (): void => resolve();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
  await server.close();
  if (!json) console.log("Preview stopped.");
  return 0;
}

async function commandSchema(
  rest: string[],
  values: { json?: boolean; out?: string },
): Promise<number> {
  if (rest.length !== 0) throw new UsageError('"schema" does not take a scene file');
  const schema = sceneJsonSchema();
  const text = `${JSON.stringify(schema, null, 2)}\n`;
  if (values.out !== undefined) {
    if (values.out.trim() === "") throw new UsageError("--out must be a file path");
    const outPath = path.resolve(values.out);
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, text, "utf8");
    if (values.json) {
      printJson({ ok: true, output: outPath });
    } else {
      console.log(`Wrote JSON Schema to ${outPath}`);
    }
  } else {
    process.stdout.write(text);
  }
  return 0;
}

async function dispatch(
  command: string,
  rest: string[],
  values: {
    json?: boolean;
    strict?: boolean;
    trace?: boolean;
    "keep-frames"?: boolean;
    output?: string;
    out?: string;
    expect?: string;
    time?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
    port?: string;
    patch?: string;
    "dry-run"?: boolean;
    "max-rounds"?: string;
    mode?: string;
    from?: string;
  },
): Promise<number> {
  switch (command) {
    case "validate":
      return commandValidate(rest, values);
    case "check":
      return commandCheck(rest, values);
    case "verify":
      return commandVerify(rest, values);
    case "still":
      return commandStill(rest, values);
    case "render":
      return commandRender(rest, values);
    case "export":
      return commandExport(rest, values);
    case "patch":
      return commandPatch(rest, values);
    case "fix":
      return commandFix(rest, values);
    case "captions":
      return commandCaptions(rest, values);
    case "verify-artifact":
      return commandVerifyArtifact(rest, values);
    case "preview":
      return commandPreview(rest, values);
    case "schema":
      return commandSchema(rest, values);
    case "mcp":
      if (rest.length !== 0) throw new UsageError('"mcp" does not take arguments');
      await runMcpServer();
      return 0;
    default:
      throw new UsageError(`Unknown command "${command}"`);
  }
}

async function main(argv: string[]): Promise<number> {
  let values: {
    help?: boolean;
    version?: boolean;
    json?: boolean;
    strict?: boolean;
    trace?: boolean;
    "keep-frames"?: boolean;
    output?: string;
    out?: string;
    expect?: string;
    time?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
    port?: string;
    patch?: string;
    "dry-run"?: boolean;
    "max-rounds"?: string;
    mode?: string;
    from?: string;
  };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      options: PARSE_OPTIONS,
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    console.error('Run "sceneproof --help" for usage.');
    return 2;
  }

  if (values.version) {
    console.log(packageVersion());
    return 0;
  }
  if (values.help || positionals.length === 0 || positionals[0] === "help") {
    process.stdout.write(USAGE);
    return 0;
  }

  const [command, ...rest] = positionals;
  const json = Boolean(values.json);
  try {
    return await dispatch(command!, rest, values);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`Error: ${error.message}`);
      console.error('Run "sceneproof --help" for usage.');
      return 2;
    }
    if (error instanceof CheckFailure) {
      if (json) {
        printJson({
          ok: false,
          phase: "strict-check",
          error: error.message,
          issues: error.issues,
        });
      } else {
        console.error(`Strict checks failed with ${error.issues.length} warning${error.issues.length === 1 ? "" : "s"}:`);
        for (const issue of error.issues) console.error(formatRuntimeIssue(issue));
      }
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (json) {
      printJson({ ok: false, error: message });
    } else {
      console.error(`Error: ${message}`);
    }
    return 1;
  }
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
