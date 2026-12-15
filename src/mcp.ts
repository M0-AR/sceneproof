import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { packageVersion } from "./paths.js";
import {
  CheckFailure,
  checkScene,
  renderStill,
  renderVideo,
} from "./renderer.js";
import { sceneJsonSchema, type Scene } from "./schema.js";
import { summarizeScene } from "./summary.js";
import { validateScene, type Issue } from "./validate.js";

const MCP_INSTRUCTIONS = [
  "SceneProof validates and renders declarative 3D motion scenes as PNG stills or MP4 videos.",
  "Call get_schema first to learn the scene JSON contract, then validate_scene before rendering.",
  "check_scene samples the timeline in headless Chromium and reports overlay/entity visibility problems; pass strict=true to make warnings fail.",
  "render_still and render_video write outputs only inside the server working directory. Pass assetDir for scenes with model entities.",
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
        "Return the JSON Schema (draft 2020-12, input form) for a SceneProof scene: canvas, fps, duration, background, camera, materials, entities, overlays, and tracks.",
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
        "Validate a scene, then mount it in headless Chromium (pinned software WebGL) and sample its timeline. Reports overlay-offscreen, overlay-safe-area, overlay-overlap, and entity-offscreen warnings with target IDs and time ranges. With strict=true, ok is false when warnings exist.",
      inputSchema: z.object({
        scene: sceneArg,
        assetDir: assetDirArg,
        strict: z.boolean().default(false).describe("Treat warnings as failures."),
        samplesPerSecond: samplesArg,
        width: widthArg,
        height: heightArg,
      }),
      annotations: READ_ONLY,
    },
    async ({ scene, assetDir, strict, samplesPerSecond, width, height }) =>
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
