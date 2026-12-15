#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { runMcpServer } from "./mcp.js";
import { packageVersion } from "./paths.js";
import {
  CheckFailure,
  checkScene,
  renderStill,
  renderVideo,
  type RenderProgress,
} from "./renderer.js";
import { sceneJsonSchema, type Scene } from "./schema.js";
import { startSceneServer } from "./server.js";
import { summarizeScene } from "./summary.js";
import { formatIssue, loadSceneFile, type Issue } from "./validate.js";

class UsageError extends Error {}

const PARSE_OPTIONS = {
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  json: { type: "boolean" },
  strict: { type: "boolean" },
  "keep-frames": { type: "boolean" },
  output: { type: "string", short: "o" },
  out: { type: "string" },
  time: { type: "string", short: "t" },
  width: { type: "string" },
  height: { type: "string" },
  "samples-per-second": { type: "string" },
  port: { type: "string" },
} as const;

const USAGE = `SceneProof ${packageVersion()} - agent-native 3D motion rendering

Usage:
  sceneproof validate <scene.json> [--json]
  sceneproof check <scene.json> [--json] [--strict] [--samples-per-second N] [--width N --height N]
  sceneproof still <scene.json> --output <image.png> [--time S] [--width N --height N] [--json]
  sceneproof render <scene.json> --output <video.mp4> [--strict] [--keep-frames] [--samples-per-second N] [--width N --height N] [--json]
  sceneproof preview <scene.json> [--port N] [--json]
  sceneproof schema [--out <file.json>]
  sceneproof mcp
  sceneproof --help | --version

Options:
  -o, --output <path>        Output file for still or render
  -t, --time <seconds>       Still timestamp (default 0)
      --width, --height N    Even output dimensions, 16-4096 (provide both)
      --samples-per-second N Timeline checks per second, 0.25-30 (default 4)
      --strict               Treat runtime check warnings as failures
      --keep-frames          Keep rendered PNG frames next to the video
      --json                 Machine-readable JSON on stdout
      --out <file>           Write the JSON Schema to a file (schema command)
      --port N               Preview port, 0 chooses a free port (default 0)
  -h, --help                 Show this help
  -v, --version              Show the version

Commands:
  validate   Check JSON syntax, schema, references, tracks, and model assets
  check      Mount in headless Chromium and sample the timeline for visibility warnings
  still      Render one PNG frame
  render     Render PNG frames, encode H.264 MP4, and write proof sheet + report
  preview    Serve an interactive browser preview
  schema     Print the scene JSON Schema (draft 2020-12, input form)
  mcp        Run the Model Context Protocol server over stdio

Examples:
  sceneproof validate examples/launch.json
  sceneproof check examples/launch.json --strict
  sceneproof still examples/launch.json --time 2.5 -o out/launch.png
  sceneproof render examples/launch.json -o out/launch.mp4 --strict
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
    "keep-frames"?: boolean;
    output?: string;
    out?: string;
    time?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
    port?: string;
  },
): Promise<number> {
  switch (command) {
    case "validate":
      return commandValidate(rest, values);
    case "check":
      return commandCheck(rest, values);
    case "still":
      return commandStill(rest, values);
    case "render":
      return commandRender(rest, values);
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
    "keep-frames"?: boolean;
    output?: string;
    out?: string;
    time?: string;
    width?: string;
    height?: string;
    "samples-per-second"?: string;
    port?: string;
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
