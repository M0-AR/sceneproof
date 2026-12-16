import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { hashFileSha256, verifyArtifactManifest } from "./artifact.js";
import { cuesToCaptions, parseCaptionFile, toSrt, toVtt } from "./captions.js";
import { fixDocuments } from "./fix.js";
import { packageVersion } from "./paths.js";
import {
  CheckFailure,
  checkScene,
  exportScene,
  renderStill,
  renderVideo,
  verifyScene,
} from "./renderer.js";
import { sceneJsonSchema, type Scene } from "./schema.js";
import { summarizeScene } from "./summary.js";
import { applyUpdateTransaction, atomicWriteFile, type UpdateStep } from "./transaction.js";
import { validateScene, type Issue } from "./validate.js";
import { validateExpectations } from "./verify.js";

const MCP_INSTRUCTIONS = [
  "SceneProof validates and renders declarative 3D motion scenes as PNG stills or MP4 videos.",
  "Call get_schema first to learn the scene JSON contract, then validate_scene before rendering.",
  "check_scene samples the timeline in headless Chromium and reports overlay/entity visibility problems; pass strict=true to make warnings fail.",
  "verify_scene checks brief expectations (visible, hidden, staysInFrame, appearsBefore, moves) against the sampled timeline and returns expected vs actual results with traces.",
  "patch_scene applies atomic RFC 6902 JSON Patch operations or labeled update steps and rolls back on failure; fix_scene applies structured suggestedPatch fixes automatically.",
  "export_scene renders every export preset with its safe area, writes reports and a verifiable manifest; export_captions and import_captions handle SRT/VTT; verify_artifact rechecks manifest subjects; check_scene accepts a custom safeArea.",
  "render_still, render_video, patch_scene, fix_scene, export_scene, and export_captions write only inside the server working directory. Pass assetDir for scenes with model entities.",
].join(" ");

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITES = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

const sceneArg = z
  .record(z.string(), z.unknown())
  .describe("Scene object following the schema returned by get_schema.");
const assetDirArg = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Optional directory containing model assets, relative to the server working directory. Required when the scene contains model entities.",
  );
const widthArg = z.number().int().min(16).max(4096).optional().describe("Optional even output width; defaults to scene.canvas.width.");
const heightArg = z.number().int().min(16).max(4096).optional().describe("Optional even output height; defaults to scene.canvas.height.");
const samplesArg = z
  .number()
  .min(0.25)
  .max(30)
  .default(4)
  .describe("Runtime check samples per second of scene time (default 4).");
const expectationsArg = z
  .record(z.string(), z.unknown())
  .describe(
    "Expectations object following the verify format: { version: 1, expectations: [...] } with visible, hidden, staysInFrame, appearsBefore, and moves checks.",
  );
const safeAreaArg = z
  .object({
    top: z.number().min(0).max(0.45),
    right: z.number().min(0).max(0.45),
    bottom: z.number().min(0).max(0.45),
    left: z.number().min(0).max(0.45),
    entityIds: z.array(z.string().min(1)).max(500).optional(),
  })
  .strict()
  .optional()
  .describe("Optional normalized safe-area insets (0-0.45) and optional entity IDs to check.");
const patchOpsArg = z.array(z.unknown()).min(1).max(1000);
const updateStepsArg = z
  .array(
    z
      .object({
        label: z.string().min(1).max(120).optional(),
        patch: patchOpsArg,
      })
      .strict(),
  )
  .min(1)
  .max(100);

function textResult(value: unknown, isError = false): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function guard(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    return textResult({ ok: false, error: errorText(error) }, true);
  }
}

function workRoot(): string {
  return realpathSync(process.cwd());
}

function resolveWithinCwd(candidate: string, label: string): string {
  if (candidate.length === 0 || candidate.includes("\0")) {
    throw new Error(`${label} must be a non-empty relative path`);
  }
  if (path.isAbsolute(candidate)) {
    throw new Error(`${label} must be relative to the server working directory`);
  }
  const root = workRoot();
  const resolved = path.resolve(root, candidate);
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error(`${label} must stay inside ${root}`);
  }
  const segments = path.relative(root, resolved).split(path.sep);
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let exists = false;
    try {
      lstatSync(current);
      exists = true;
    } catch {
      exists = false;
    }
    if (!exists) break;
    let real: string;
    try {
      real = realpathSync(current);
    } catch {
      throw new Error(`${label} contains an unresolvable path component: ${path.relative(root, current)}`);
    }
    if (real !== root && !real.startsWith(`${root}${path.sep}`)) {
      throw new Error(`${label} resolves outside ${root} through a symlink`);
    }
  }
  return resolved;
}

function resolveAssetDir(input: string | undefined): string | undefined {
  if (input === undefined) return undefined;
  const resolved = resolveWithinCwd(input, "assetDir");
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error(`assetDir is not a directory: ${input}`);
  }
  return realpathSync(resolved);
}

function resolveOutputPath(input: string): string {
  const resolved = resolveWithinCwd(input, "output");
  if (existsSync(resolved) && statSync(resolved).isDirectory()) {
    throw new Error(`output must be a file path: ${input}`);
  }
  return resolved;
}

function resolveDirectoryPath(input: string, label: string): string {
  const resolved = resolveWithinCwd(input, label);
  if (existsSync(resolved) && !statSync(resolved).isDirectory()) {
    throw new Error(`${label} must be a directory path: ${input}`);
  }
  return resolved;
}

type PreparedScene =
  | { ok: true; scene: Scene; sceneDir?: string }
  | { ok: false; issues: Issue[] };

function prepareScene(
  input: Record<string, unknown>,
  assetDirInput: string | undefined,
  requireAssetDirForModels: boolean,
): PreparedScene {
  const assetDir = resolveAssetDir(assetDirInput);
  const result = validateScene(input, {
    sceneDir: assetDir,
    checkAssets: assetDir !== undefined,
  });
  if (!result.ok || !result.scene) return { ok: false, issues: result.issues };
  const scene = result.scene;
  if (
    requireAssetDirForModels &&
    assetDir === undefined &&
    scene.entities.some((entity) => entity.type === "model")
  ) {
    return {
      ok: false,
      issues: [
        {
          code: "asset.directory_required",
          severity: "error",
          path: "/entities",
          message: "Scene contains model entities but no assetDir was provided",
          hint: "Pass assetDir (relative to the server working directory) containing the model files.",
        },
      ],
    };
  }
  return assetDir === undefined
    ? { ok: true, scene }
    : { ok: true, scene, sceneDir: assetDir };
}

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: "sceneproof", version: packageVersion() },
    {
      capabilities: { tools: {} },
      instructions: MCP_INSTRUCTIONS,
      logger: {
        debug: (...args: unknown[]) => console.error(...args),
        warn: (...args: unknown[]) => console.error(...args),
      },
    },
  );

  server.registerTool(
    "get_schema",
    {
      title: "Get SceneProof scene schema",
      description:
        "Return the JSON Schema (draft 2020-12, input form) for a SceneProof scene: canvas, fps, duration, background, camera, materials, entities, overlays, tracks, captions, and export presets.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => textResult(sceneJsonSchema()),
  );

  server.registerTool(
    "validate_scene",
    {
      title: "Validate a SceneProof scene",
      description:
        "Statically validate a scene object: Zod schema, JSON Pointer issue paths, stable error codes, parenting, materials, and track rules. If assetDir is supplied, model paths are also checked against files in that directory.",
      inputSchema: z.object({
        scene: sceneArg,
        assetDir: assetDirArg,
      }),
      annotations: READ_ONLY,
    },
    async ({ scene, assetDir }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, false);
        if (!prepared.ok) {
          return textResult({ ok: false, issues: prepared.issues });
        }
        return textResult({
          ok: true,
          summary: summarizeScene(prepared.scene),
          issues: [],
        });
      }),
  );

  server.registerTool(
    "check_scene",
    {
      title: "Check scene visibility in a browser",
      description:
        "Validate a scene, then mount it in headless Chromium (pinned software WebGL) and sample its timeline. Reports overlay-offscreen, overlay-safe-area, overlay-overlap, overlay-clipped, overlay-contrast, caption-offscreen, caption-safe-area, caption-clipped, caption-contrast, entity-offscreen, and entity-safe-area warnings/errors with target IDs and time ranges. With strict=true, ok is false when issues exist.",
      inputSchema: z.object({
        scene: sceneArg,
        assetDir: assetDirArg,
        strict: z.boolean().default(false).describe("Treat warnings as failures."),
        samplesPerSecond: samplesArg,
        width: widthArg,
        height: heightArg,
        safeArea: safeAreaArg,
      }),
      annotations: READ_ONLY,
    },
    async ({ scene, assetDir, strict, samplesPerSecond, width, height, safeArea }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, true);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues });
        }
        const result = await checkScene(prepared.scene, prepared.sceneDir, {
          strict,
          samplesPerSecond,
          width,
          height,
          ...(safeArea ? { safeArea } : {}),
        });
        return textResult({
          ok: result.ok,
          phase: "runtime",
          strict: result.strict,
          samples: result.samples,
          warnings: result.warnings,
          summary: summarizeScene(prepared.scene),
          environment: result.environment,
        });
      }),
  );

  server.registerTool(
    "verify_scene",
    {
      title: "Verify a scene against brief expectations",
      description:
        "Validate a scene and an expectations object, then mount the scene in headless Chromium and sample its timeline. Evaluates visible, hidden, staysInFrame, appearsBefore, and moves expectations, returning pass/fail with expected vs actual and per-sample traces. Window boundaries are sampled exactly; ok is false when any expectation fails.",
      inputSchema: z.object({
        scene: sceneArg,
        expectations: expectationsArg,
        assetDir: assetDirArg,
        samplesPerSecond: samplesArg,
        width: widthArg,
        height: heightArg,
      }),
      annotations: READ_ONLY,
    },
    async ({ scene, expectations, assetDir, samplesPerSecond, width, height }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, true);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues });
        }
        const validated = validateExpectations(expectations, prepared.scene);
        if (!validated.ok || !validated.expectations) {
          return textResult({ ok: false, phase: "expectations", issues: validated.issues });
        }
        const result = await verifyScene(prepared.scene, prepared.sceneDir, validated.expectations, {
          samplesPerSecond,
          width,
          height,
        });
        return textResult({
          ok: result.ok,
          phase: "verify",
          samples: result.samples,
          passed: result.passed,
          failed: result.failed,
          results: result.results,
          summary: summarizeScene(prepared.scene),
          environment: result.environment,
        });
      }),
  );

  server.registerTool(
    "render_still",
    {
      title: "Render a SceneProof still",
      description:
        "Validate a scene and render one PNG frame at the requested time (default 0) in headless Chromium. Writes the PNG to output (relative to the server working directory, overwriting an existing file) and returns both metadata and the PNG image content. Run validate_scene or check_scene first when iterating.",
      inputSchema: z.object({
        scene: sceneArg,
        output: z.string().min(1).describe("Output PNG path relative to the server working directory."),
        assetDir: assetDirArg,
        time: z.number().min(0).optional().describe("Scene time in seconds; defaults to 0."),
        width: widthArg,
        height: heightArg,
      }),
      annotations: WRITES,
    },
    async ({ scene, output, assetDir, time, width, height }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, true);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues }, true);
        }
        const outputPath = resolveOutputPath(output);
        const result = await renderStill(prepared.scene, prepared.sceneDir, {
          output: outputPath,
          ...(time === undefined ? {} : { time }),
          ...(width === undefined ? {} : { width }),
          ...(height === undefined ? {} : { height }),
        });
        const png = await readFile(result.output);
        return {
          content: [
            { type: "text", text: JSON.stringify(result, null, 2) },
            { type: "image", data: png.toString("base64"), mimeType: "image/png" },
          ],
        };
      }),
  );

  server.registerTool(
    "render_video",
    {
      title: "Render a SceneProof video",
      description:
        "Validate a scene, sample runtime checks, render every frame as PNG in headless Chromium, encode H.264 MP4 with FFmpeg, and write a 6-frame proof sheet and JSON report beside the output. Paths are relative to the server working directory; existing outputs are overwritten. Long renders hold a browser and FFmpeg process for the duration.",
      inputSchema: z.object({
        scene: sceneArg,
        output: z.string().min(1).describe("Output MP4 path relative to the server working directory."),
        assetDir: assetDirArg,
        strict: z.boolean().default(false).describe("Abort before rendering if runtime checks emit warnings."),
        samplesPerSecond: samplesArg,
        width: widthArg,
        height: heightArg,
      }),
      annotations: WRITES,
    },
    async ({ scene, output, assetDir, strict, samplesPerSecond, width, height }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, true);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues }, true);
        }
        const outputPath = resolveOutputPath(output);
        try {
          const result = await renderVideo(prepared.scene, prepared.sceneDir, {
            output: outputPath,
            strict,
            samplesPerSecond,
            ...(width === undefined ? {} : { width }),
            ...(height === undefined ? {} : { height }),
          });
          return textResult(result);
        } catch (error) {
          if (error instanceof CheckFailure) {
            return textResult(
              { ok: false, phase: "strict-check", error: error.message, issues: error.issues },
              true,
            );
          }
          throw error;
        }
      }),
  );

  server.registerTool(
    "patch_scene",
    {
      title: "Apply transactional JSON Patch updates to a scene",
      description:
        "Validate a scene, apply one RFC 6902 JSON Patch array or an ordered list of labeled update steps to a copy, and roll back everything if any patch operation or resulting validation/runtime check fails. Returns the updated scene, per-step issues, and a hashed transcript. Optionally writes the updated scene atomically to output inside the server working directory.",
      inputSchema: z.object({
        scene: sceneArg,
        patch: patchOpsArg.optional().describe("RFC 6902 operations; provide either patch or steps."),
        steps: updateStepsArg.optional().describe("Labeled update steps; provide either patch or steps."),
        assetDir: assetDirArg,
        output: z.string().min(1).optional().describe("Optional updated scene JSON path relative to the server working directory."),
        strict: z.boolean().default(false).describe("Run the browser runtime check after each step."),
        samplesPerSecond: samplesArg,
      }),
      annotations: WRITES,
    },
    async ({ scene, patch, steps, assetDir, output, strict, samplesPerSecond }) =>
      guard(async () => {
        if ((patch === undefined) === (steps === undefined)) {
          return textResult(
            {
              ok: false,
              phase: "patch",
              issues: [
                {
                  code: "patch.input",
                  severity: "error",
                  message: "Provide exactly one of patch or steps",
                  hint: "Pass patch as a JSON Patch array or steps as [{ label?, patch }].",
                },
              ],
            },
            true,
          );
        }
        const prepared = prepareScene(scene, assetDir, strict);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues }, true);
        }
        const outputPath = output === undefined ? undefined : resolveOutputPath(output);
        const updateSteps: UpdateStep[] =
          patch !== undefined ? [{ patch: patch as UpdateStep["patch"] }] : (steps as UpdateStep[]);
        const result = await applyUpdateTransaction(
          scene,
          updateSteps,
          {
            ...(prepared.sceneDir !== undefined ? { sceneDir: prepared.sceneDir } : {}),
            checkAssets: prepared.sceneDir !== undefined,
            ...(strict
              ? {
                  checkStep: async (candidate: Scene) => {
                    const runtime = await checkScene(candidate, prepared.sceneDir, {
                      strict: true,
                      samplesPerSecond,
                    });
                    return { ok: runtime.ok, issues: runtime.warnings };
                  },
                }
              : {}),
          },
        );
        let written: string | null = null;
        if (result.ok && outputPath !== undefined) {
          await mkdir(path.dirname(outputPath), { recursive: true });
          atomicWriteFile(outputPath, `${JSON.stringify(result.scene, null, 2)}\n`);
          written = outputPath;
        }
        return textResult({
          ok: result.ok,
          phase: "patch",
          rolledBack: result.rolledBack,
          appliedSteps: result.appliedSteps,
          ...(result.failedStep !== undefined ? { failedStep: result.failedStep } : {}),
          issues: result.issues,
          transcript: result.transcript,
          transcriptSha256: result.transcriptSha256,
          scene: result.scene,
          written,
        });
      }),
  );

  server.registerTool(
    "fix_scene",
    {
      title: "Automatically fix a scene with structured suggested patches",
      description:
        "Validate a scene (and optional expectations), then repeatedly apply structured RFC 6902 suggestedPatch fixes from schema/semantic/expectation issues until no more fixable issues remain. Stops on cycles, reports every applied fix and remaining issue, and optionally writes the fixed scene atomically to output inside the server working directory.",
      inputSchema: z.object({
        scene: sceneArg,
        expectations: expectationsArg.optional(),
        assetDir: assetDirArg,
        maxSteps: z.number().int().min(1).max(1000).default(100).describe("Maximum automatic fix steps."),
        output: z.string().min(1).optional().describe("Optional fixed scene JSON path relative to the server working directory."),
      }),
      annotations: WRITES,
    },
    async ({ scene, expectations, assetDir, maxSteps, output }) =>
      guard(async () => {
        const assetDirResolved = resolveAssetDir(assetDir);
        const outputPath = output === undefined ? undefined : resolveOutputPath(output);
        const result = fixDocuments(scene, {
          ...(assetDirResolved !== undefined ? { sceneDir: assetDirResolved, checkAssets: true } : {}),
          ...(expectations !== undefined ? { expectations } : {}),
          maxSteps,
        });
        let written: string | null = null;
        if (result.ok && result.sceneChanged && outputPath !== undefined) {
          await mkdir(path.dirname(outputPath), { recursive: true });
          atomicWriteFile(outputPath, `${JSON.stringify(result.scene, null, 2)}\n`);
          written = outputPath;
        }
        return textResult({ ...result, phase: "fix", written });
      }),
  );

  server.registerTool(
    "export_scene",
    {
      title: "Export all scene presets with reports and a verifiable manifest",
      description:
        "Validate a scene, then render every export preset at its dimensions, fps (for videos), and safe area using stills or video mode. Writes stills/videos, proof sheets, per-preset reports, SRT/VTT captions when present, and export.manifest.json with SHA-256 subjects inside outputDir (relative to the server working directory). With strict=true, abort on runtime issues.",
      inputSchema: z.object({
        scene: sceneArg,
        outputDir: z.string().min(1).describe("Output directory relative to the server working directory."),
        assetDir: assetDirArg,
        mode: z.enum(["stills", "videos"]).default("stills").describe("Render each preset as a still or video."),
        time: z.number().min(0).optional().describe("Optional still timestamp in seconds (defaults to scene midpoint)."),
        strict: z.boolean().default(false).describe("Fail when runtime checks report issues."),
        samplesPerSecond: samplesArg,
      }),
      annotations: WRITES,
    },
    async ({ scene, outputDir, assetDir, mode, time, strict, samplesPerSecond }) =>
      guard(async () => {
        const prepared = prepareScene(scene, assetDir, true);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues }, true);
        }
        const resolvedDir = resolveDirectoryPath(outputDir, "outputDir");
        await mkdir(resolvedDir, { recursive: true });
        try {
          const result = await exportScene(prepared.scene, prepared.sceneDir, {
            outputDir: resolvedDir,
            mode,
            strict,
            samplesPerSecond,
            ...(time === undefined ? {} : { time }),
          });
          return textResult({ ...result, phase: "export" });
        } catch (error) {
          if (error instanceof CheckFailure) {
            return textResult(
              { ok: false, phase: "strict-check", error: error.message, issues: error.issues },
              true,
            );
          }
          throw error;
        }
      }),
  );

  server.registerTool(
    "export_captions",
    {
      title: "Export scene captions as SRT or WebVTT",
      description:
        "Validate a scene and write its captions to a .srt or .vtt file inside the server working directory. Returns cue count, bytes, SHA-256, and the serialized caption text.",
      inputSchema: z.object({
        scene: sceneArg,
        output: z.string().min(1).describe("Output .srt or .vtt path relative to the server working directory."),
      }),
      annotations: WRITES,
    },
    async ({ scene, output }) =>
      guard(async () => {
        const ext = path.extname(output).toLowerCase();
        if (ext !== ".srt" && ext !== ".vtt") {
          throw new Error("output must end with .srt or .vtt");
        }
        const prepared = prepareScene(scene, undefined, false);
        if (!prepared.ok) {
          return textResult({ ok: false, phase: "validate", issues: prepared.issues }, true);
        }
        if (prepared.scene.captions.length === 0) {
          throw new Error("Scene has no captions to export");
        }
        const outputPath = resolveOutputPath(output);
        await mkdir(path.dirname(outputPath), { recursive: true });
        const content =
          ext === ".srt" ? toSrt(prepared.scene.captions) : toVtt(prepared.scene.captions);
        await writeFile(outputPath, content, "utf8");
        return textResult({
          ok: true,
          phase: "captions",
          output: outputPath,
          format: ext.slice(1),
          cues: prepared.scene.captions.length,
          bytes: Buffer.byteLength(content, "utf8"),
          sha256: await hashFileSha256(outputPath),
          content,
        });
      }),
  );

  server.registerTool(
    "import_captions",
    {
      title: "Parse SRT or WebVTT captions into scene caption objects",
      description:
        "Parse SRT or WebVTT text into timed caption objects { id, start, end, text } with normalized timestamps and stripped formatting tags. Add the returned captions to a scene's captions array, then run validate_scene to apply style defaults and check semantics.",
      inputSchema: z.object({
        content: z.string().min(1).max(1_000_000).describe("Raw SRT or WebVTT file text."),
        format: z.enum(["srt", "vtt"]).optional().describe("Optional explicit format; auto-detected from WEBVTT header when omitted."),
      }),
      annotations: READ_ONLY,
    },
    async ({ content, format }) =>
      guard(async () => {
        const cues = parseCaptionFile(content, format);
        if (cues.length === 0) {
          return textResult({ ok: false, phase: "captions", error: "Caption content contains no cues" }, true);
        }
        const captions = cuesToCaptions(cues);
        return textResult({
          ok: true,
          phase: "captions",
          format: format ?? (/^\uFEFF?WEBVTT/.test(content) ? "vtt" : "srt"),
          cues: cues.length,
          captions,
        });
      }),
  );

  server.registerTool(
    "verify_artifact",
    {
      title: "Verify a SceneProof artifact manifest and its files",
      description:
        "Read a SceneProof manifest JSON inside the server working directory and verify every subject file exists within the manifest directory with matching byte size and SHA-256 digest. Reports manifest, subject, and integrity issues without modifying files.",
      inputSchema: z.object({
        manifest: z.string().min(1).describe("Manifest JSON path relative to the server working directory."),
      }),
      annotations: READ_ONLY,
    },
    async ({ manifest }) =>
      guard(async () => {
        const manifestPath = resolveWithinCwd(manifest, "manifest");
        if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
          throw new Error(`manifest is not a readable file: ${manifest}`);
        }
        const result = verifyArtifactManifest(manifestPath);
        return textResult({ ...result, phase: "verify-artifact" });
      }),
  );

  return server;
}

export async function runMcpServer(): Promise<void> {
  const handle = serveStdio(createMcpServer, {
    onerror: (error) => {
      console.error(`sceneproof mcp: ${error.message}`);
    },
  });
  let stop: (() => void) | undefined;
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const stopOnce = (): void => {
    stop?.();
  };
  const onSignal = (): void => {
    void handle.close().finally(stopOnce);
  };
  process.stdin.once("end", stopOnce);
  process.stdin.once("close", stopOnce);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  await stopped;
  await handle.close();
  process.stdin.off("end", stopOnce);
  process.stdin.off("close", stopOnce);
  process.off("SIGINT", onSignal);
  process.off("SIGTERM", onSignal);
}
