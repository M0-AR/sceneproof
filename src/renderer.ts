import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import {
  artifactSubject,
  hashSceneAssets,
  writeArtifactManifest,
  type ArtifactManifest,
  type ArtifactSubject,
} from "./artifact.js";
import { toSrt, toVtt } from "./captions.js";
import { hashJson } from "./patch.js";
import { packageVersion, runtimeBundlePath } from "./paths.js";
import type { RuntimeCheckOptions as CheckOptions, RuntimeProbe } from "./probe.js";
import type { Scene } from "./schema.js";
import { startSceneServer, type SceneServer } from "./server.js";
import type { Issue } from "./validate.js";
import {
  evaluateExpectations,
  type Expectation,
  type ExpectationsFile,
  type ExpectationResult,
} from "./verify.js";

const require = createRequire(import.meta.url);

export const CHROMIUM_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--disable-gpu",
  "--disable-dev-shm-usage",
  "--hide-scrollbars",
  "--force-color-profile=srgb",
];

export class CheckFailure extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(`Scene checks reported ${issues.length} warning${issues.length === 1 ? "" : "s"} in strict mode`);
    this.name = "CheckFailure";
    this.issues = issues;
  }
}

export interface RuntimeInfo {
  three: string;
  width: number;
  height: number;
  webglVersion: string;
  renderer: string;
  vendor: string;
  maxTextureSize: number;
}

export interface RenderEnvironment {
  sceneproof: string;
  node: string;
  platform: string;
  arch: string;
  playwright: string;
  browser: string;
  userAgent: string;
  runtime: RuntimeInfo;
}

export interface DimensionOptions {
  width?: number;
  height?: number;
}

export function resolveDimensions(scene: Scene, options: DimensionOptions = {}): { width: number; height: number } {
  const width = options.width ?? scene.canvas.width;
  const height = options.height ?? scene.canvas.height;
  if (!Number.isInteger(width) || width < 16 || width > 4096 || width % 2 !== 0) {
    throw new Error(`Output width must be an even integer between 16 and 4096 (got ${width})`);
  }
  if (!Number.isInteger(height) || height < 16 || height > 4096 || height % 2 !== 0) {
    throw new Error(`Output height must be an even integer between 16 and 4096 (got ${height})`);
  }
  return { width, height };
}

export function sceneForRender(scene: Scene, options: DimensionOptions = {}): Scene {
  const { width, height } = resolveDimensions(scene, options);
  if (width === scene.canvas.width && height === scene.canvas.height) return scene;
  return { ...scene, canvas: { width, height } };
}

interface Session {
  scene: Scene;
  server: SceneServer;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  environment: RenderEnvironment;
  renderAt(time: number): Promise<void>;
  check(options?: CheckOptions): Promise<Issue[]>;
  probe(): Promise<RuntimeProbe>;
  screenshot(): Promise<Buffer>;
  close(): Promise<void>;
}

function playwrightVersion(): string {
  try {
    const pkg = require("playwright/package.json") as { version: string };
    return pkg.version;
  } catch {
    return "unknown";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.split("\n")[0] ?? error.message : String(error);
}

async function openSession(scene: Scene, sceneDir: string | undefined): Promise<Session> {
  if (!existsSync(runtimeBundlePath())) {
    throw new Error(`Runtime bundle not found at ${runtimeBundlePath()}. Run "npm run build" first.`);
  }

  const server = await startSceneServer({ scene, sceneDir });
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let page: Page | undefined;
  const pageErrors: string[] = [];

  const cleanup = async (): Promise<void> => {
    try {
      await page?.close();
    } catch {
      void 0;
    }
    try {
      await context?.close();
    } catch {
      void 0;
    }
    try {
      await browser?.close();
    } catch {
      void 0;
    }
    await server.close();
  };

  try {
    browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
    context = await browser.newContext({
      viewport: { width: scene.canvas.width, height: scene.canvas.height },
      deviceScaleFactor: 1,
      locale: "en-US",
      timezoneId: "UTC",
      colorScheme: "dark",
      reducedMotion: "reduce",
    });
    const origin = new URL(server.url).origin;
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("blob:")) {
        await route.continue();
        return;
      }
      let allowed = false;
      try {
        allowed = new URL(url).origin === origin;
      } catch {
        allowed = false;
      }
      if (allowed) {
        await route.continue();
      } else {
        await route.abort();
      }
    });

    page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });
    await page.goto(server.url, { waitUntil: "load", timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as unknown as { SceneProof?: unknown }).SceneProof), undefined, {
      timeout: 30_000,
    });

    const runtimeInfo = await page.evaluate(
      async ({ scene: sceneArg, options }) => {
        const sp = (window as unknown as { SceneProof?: { mount?: (c: string, s: unknown, o: unknown) => Promise<{ info(): unknown }> } }).SceneProof;
        if (!sp || typeof sp.mount !== "function") throw new Error("SceneProof runtime did not load");
        const handle = await sp.mount("#stage", sceneArg, options);
        (window as unknown as { __sp?: unknown }).__sp = handle;
        return handle.info() as RuntimeInfo;
      },
      {
        scene,
        options: {
          fontUrl: "/__sceneproof/inter.woff2",
          assetBaseUrl: "/assets/",
        },
      },
    );

    const browserVersion = browser.version();
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const environment: RenderEnvironment = {
      sceneproof: packageVersion(),
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      playwright: playwrightVersion(),
      browser: browserVersion,
      userAgent,
      runtime: runtimeInfo,
    };

    const activePage = page;
    const session: Session = {
      scene,
      server,
      browser,
      context,
      page: activePage,
      environment,
      async renderAt(time: number): Promise<void> {
        await activePage.evaluate((t) => {
          (window as unknown as { __sp: { renderAt(time: number): void } }).__sp.renderAt(t);
        }, time);
      },
      async check(options = {}): Promise<Issue[]> {
        return activePage.evaluate((opts) => {
          return (window as unknown as { __sp: { check(o: unknown): Issue[] } }).__sp.check(opts);
        }, options);
      },
      async probe(): Promise<RuntimeProbe> {
        return activePage.evaluate(() => {
          return (window as unknown as { __sp: { probe(): RuntimeProbe } }).__sp.probe();
        });
      },
      async screenshot(): Promise<Buffer> {
        return activePage.screenshot({ type: "png", timeout: 120_000 });
      },
      close: cleanup,
    };
    return session;
  } catch (error) {
    await cleanup();
    const extra = pageErrors.length > 0 ? ` (${pageErrors.join("; ")})` : "";
    throw new Error(`Failed to open scene: ${errorMessage(error)}${extra}`);
  }
}

export function aggregateIssues(samples: { time: number; issues: Issue[] }[]): Issue[] {
  const aggregated = new Map<string, Issue>();
  for (const sample of samples) {
    for (const issue of sample.issues) {
      const time = issue.time ?? sample.time;
      const key = `${issue.code}\0${issue.target ?? ""}\0${issue.path ?? ""}\0${issue.message}`;
      const existing = aggregated.get(key);
      if (existing) {
        existing.time = Math.min(existing.time ?? time, time);
        existing.until = Math.max(existing.until ?? time, time);
      } else {
        aggregated.set(key, { ...issue, time, until: issue.until ?? time });
      }
    }
  }
  return [...aggregated.values()].sort((a, b) => {
    return (
      (a.time ?? 0) - (b.time ?? 0) ||
      a.code.localeCompare(b.code) ||
      (a.target ?? "").localeCompare(b.target ?? "")
    );
  });
}

export function sampleCheckTimes(duration: number, samplesPerSecond: number): number[] {
  if (!Number.isFinite(samplesPerSecond) || samplesPerSecond <= 0) {
    throw new Error("samplesPerSecond must be a positive number");
  }
  const times: number[] = [];
  const lastWhole = Math.floor(duration * samplesPerSecond + 1e-9);
  for (let i = 0; i <= lastWhole; i++) {
    const t = i / samplesPerSecond;
    if (t > duration + 1e-9) break;
    times.push(Math.min(duration, t));
  }
  if (times.length === 0 || duration - times[times.length - 1]! > 1e-9) {
    times.push(duration);
  }
  return times;
}

export interface CheckSummary {
  ok: boolean;
  strict: boolean;
  samples: number;
  errors: Issue[];
  warnings: Issue[];
  environment?: RenderEnvironment;
}

export interface CheckSceneOptions {
  width?: number;
  height?: number;
  strict?: boolean;
  samplesPerSecond?: number;
  safeArea?: CheckOptions["safeArea"];
}

async function runCheckPass(
  session: Session,
  scene: Scene,
  samplesPerSecond: number,
  safeArea?: CheckOptions["safeArea"],
): Promise<{ samples: number; warnings: Issue[] }> {
  const times = sampleCheckTimes(scene.duration, samplesPerSecond);
  const findings: { time: number; issues: Issue[] }[] = [];
  for (const time of times) {
    await session.renderAt(time);
    const issues = await session.check(safeArea ? { safeArea } : {});
    for (const issue of issues) {
      if (issue.time === undefined) issue.time = time;
      if (issue.until === undefined) issue.until = issue.time;
    }
    findings.push({ time, issues });
  }
  return { samples: times.length, warnings: aggregateIssues(findings) };
}

export async function checkScene(
  scene: Scene,
  sceneDir: string | undefined,
  options: CheckSceneOptions = {},
): Promise<CheckSummary> {
  const rendered = sceneForRender(scene, options);
  const samplesPerSecond = options.samplesPerSecond ?? 4;
  const strict = options.strict ?? false;
  const session = await openSession(rendered, sceneDir);
  try {
    const result = await runCheckPass(session, rendered, samplesPerSecond, options.safeArea);
    const warnings = result.warnings;
    return {
      ok: !strict || warnings.length === 0,
      strict,
      samples: result.samples,
      errors: [],
      warnings,
      environment: session.environment,
    };
  } finally {
    await session.close();
  }
}

export function verifySampleTimes(
  duration: number,
  expectations: readonly Expectation[],
  samplesPerSecond: number,
): number[] {
  const times = sampleCheckTimes(duration, samplesPerSecond);
  for (const expectation of expectations) {
    if ("during" in expectation && expectation.during) {
      times.push(expectation.during[0], expectation.during[1]);
    }
  }
  times.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const time of times) {
    const clamped = Math.min(duration, Math.max(0, time));
    const previous = unique[unique.length - 1];
    if (previous === undefined || clamped - previous > 1e-9) unique.push(clamped);
  }
  return unique;
}

export interface VerifySceneOptions {
  width?: number;
  height?: number;
  samplesPerSecond?: number;
}

export interface VerifySummary {
  ok: boolean;
  samples: number;
  passed: number;
  failed: number;
  results: ExpectationResult[];
  environment?: RenderEnvironment;
}

export async function verifyScene(
  scene: Scene,
  sceneDir: string | undefined,
  expectations: ExpectationsFile,
  options: VerifySceneOptions = {},
): Promise<VerifySummary> {
  const rendered = sceneForRender(scene, options);
  const samplesPerSecond = options.samplesPerSecond ?? 4;
  const times = verifySampleTimes(rendered.duration, expectations.expectations, samplesPerSecond);
  const session = await openSession(rendered, sceneDir);
  try {
    const probes: RuntimeProbe[] = [];
    for (const time of times) {
      await session.renderAt(time);
      probes.push(await session.probe());
    }
    const results = evaluateExpectations(rendered, expectations, probes);
    const failed = results.filter((result) => !result.ok).length;
    return {
      ok: failed === 0,
      samples: probes.length,
      passed: results.length - failed,
      failed,
      results,
      environment: session.environment,
    };
  } finally {
    await session.close();
  }
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

async function hashFile(filePath: string): Promise<string> {
  const data = await readFile(filePath);
  return sha256(data);
}

export interface StillOptions extends DimensionOptions {
  output: string;
  time?: number;
}

export interface StillResult {
  ok: true;
  output: string;
  time: number;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  environment: RenderEnvironment;
}

export async function renderStill(
  scene: Scene,
  sceneDir: string | undefined,
  options: StillOptions,
): Promise<StillResult> {
  const time = options.time ?? 0;
  if (!Number.isFinite(time) || time < 0 || time > scene.duration + 1e-9) {
    throw new Error(`Still time must be between 0 and ${scene.duration}s (got ${time})`);
  }
  const clamped = Math.min(scene.duration, Math.max(0, time));
  const rendered = sceneForRender(scene, options);
  const outputPath = path.resolve(options.output);
  await mkdir(path.dirname(outputPath), { recursive: true });
  const session = await openSession(rendered, sceneDir);
  try {
    await session.renderAt(clamped);
    const png = await session.screenshot();
    await writeFile(outputPath, png);
    return {
      ok: true,
      output: outputPath,
      time: clamped,
      width: rendered.canvas.width,
      height: rendered.canvas.height,
      bytes: png.length,
      sha256: sha256(png),
      environment: session.environment,
    };
  } finally {
    await session.close();
  }
}

export interface RenderProgress {
  phase: "check" | "render" | "encode" | "proof" | "done";
  message?: string;
  frame?: number;
  totalFrames?: number;
  time?: number;
}

export interface RenderVideoOptions extends DimensionOptions {
  output: string;
  strict?: boolean;
  keepFrames?: boolean;
  samplesPerSecond?: number;
  safeArea?: CheckOptions["safeArea"];
  onProgress?: (progress: RenderProgress) => void;
}

export interface VideoResult {
  ok: true;
  output: string;
  proof: string;
  report: string;
  manifest: string;
  manifestSha256: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  duration: number;
  bytes: number;
  sha256: string;
  proofBytes: number;
  proofSha256: string;
  check: CheckSummary;
  environment: RenderEnvironment;
  framesKept?: string;
}

function runProcess(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        reject(
          new Error(
            `${command} was not found on PATH. Install FFmpeg (with libx264) to encode video and build proof sheets.`,
          ),
        );
      } else {
        reject(error);
      }
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${command} exited with code ${code}: ${(stderr || stdout).trim()}`));
      }
    });
  });
}

let cachedFfmpegVersion: string | undefined;

async function ffmpegVersion(): Promise<string> {
  if (cachedFfmpegVersion !== undefined) return cachedFfmpegVersion;
  try {
    const { stdout } = await runProcess("ffmpeg", ["-version"]);
    cachedFfmpegVersion = stdout.split("\n")[0]?.trim() ?? "unknown";
  } catch {
    cachedFfmpegVersion = "unavailable";
  }
  return cachedFfmpegVersion;
}

function framePath(framesDir: string, index: number): string {
  return path.join(framesDir, `frame-${String(index).padStart(6, "0")}.png`);
}

function sidecarBase(outputPath: string): string {
  const ext = path.extname(outputPath);
  return ext ? outputPath.slice(0, -ext.length) : outputPath;
}

async function createProofSheet(
  framesDir: string,
  totalFrames: number,
  proofPath: string,
): Promise<void> {
  const indices = Array.from({ length: 6 }, (_, i) =>
    Math.min(totalFrames - 1, Math.round((i / 5) * (totalFrames - 1))),
  );
  const inputs = indices.flatMap((index) => ["-i", framePath(framesDir, index)]);
  const scales = indices.map((_, i) => `[${i}:v]scale=640:-2[s${i}]`).join(";");
  const filter =
    `${scales};[s0][s1][s2]hstack=inputs=3[top];[s3][s4][s5]hstack=inputs=3[bottom];[top][bottom]vstack=inputs=2[out]`;
  await runProcess("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...inputs,
    "-filter_complex",
    filter,
    "-map",
    "[out]",
    "-frames:v",
    "1",
    "-update",
    "1",
    proofPath,
  ]);
}

export async function renderVideo(
  scene: Scene,
  sceneDir: string | undefined,
  options: RenderVideoOptions,
): Promise<VideoResult> {
  const rendered = sceneForRender(scene, options);
  const { width, height } = rendered.canvas;
  const fps = rendered.fps;
  const totalFrames = Math.max(1, Math.round(rendered.duration * fps));
  const samplesPerSecond = options.samplesPerSecond ?? 4;
  const strict = options.strict ?? false;
  const progress = options.onProgress ?? (() => undefined);
  const outputPath = path.resolve(options.output);
  const base = sidecarBase(outputPath);
  const proofPath = `${base}.proof.png`;
  const reportPath = `${base}.report.json`;
  const outputDir = path.dirname(outputPath);
  const framesDir = options.keepFrames
    ? `${base}.frames`
    : await mkdtemp(path.join(os.tmpdir(), "sceneproof-frames-"));
  let keepDirectory = Boolean(options.keepFrames);
  let session: Session | undefined;

  try {
    await mkdir(outputDir, { recursive: true });
    session = await openSession(rendered, sceneDir);
    const env = session.environment;

    progress({ phase: "check" });
    const checkResult = await runCheckPass(session, rendered, samplesPerSecond, options.safeArea);
    const check: CheckSummary = {
      ok: !strict || checkResult.warnings.length === 0,
      strict,
      samples: checkResult.samples,
      errors: [],
      warnings: checkResult.warnings,
      environment: env,
    };
    if (strict && checkResult.warnings.length > 0) {
      throw new CheckFailure(checkResult.warnings);
    }

    if (options.keepFrames) {
      await rm(framesDir, { recursive: true, force: true });
    }
    await mkdir(framesDir, { recursive: true });

    for (let i = 0; i < totalFrames; i++) {
      const time = i / fps;
      await session.renderAt(time);
      const png = await session.screenshot();
      await writeFile(framePath(framesDir, i), png);
      progress({ phase: "render", frame: i + 1, totalFrames, time });
    }

    progress({ phase: "encode", frame: totalFrames, totalFrames });
    await runProcess("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-framerate",
      String(fps),
      "-start_number",
      "0",
      "-i",
      path.join(framesDir, "frame-%06d.png"),
      "-frames:v",
      String(totalFrames),
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-an",
      outputPath,
    ]);

    progress({ phase: "proof", frame: totalFrames, totalFrames });
    await createProofSheet(framesDir, totalFrames, proofPath);

    const videoStat = await stat(outputPath);
    const proofStat = await stat(proofPath);
    const videoHash = await hashFile(outputPath);
    const proofHash = await hashFile(proofPath);
    const assets = await hashSceneAssets(rendered, sceneDir);
    const actualDuration = totalFrames / fps;
    const report = {
      tool: { name: "sceneproof", version: packageVersion() },
      generatedAt: new Date().toISOString(),
      scene: {
        title: rendered.meta.title ?? null,
        version: rendered.version,
        width,
        height,
        fps,
        duration: rendered.duration,
        entities: rendered.entities.length,
        overlays: rendered.overlays.length,
        tracks: rendered.tracks.length,
        captions: rendered.captions.length,
      },
      environment: {
        ...env,
        ffmpeg: await ffmpegVersion(),
      },
      assets,
      output: {
        video: {
          file: path.basename(outputPath),
          bytes: videoStat.size,
          sha256: videoHash,
          codec: "h264",
          pixelFormat: "yuv420p",
          preset: "medium",
          crf: 18,
          width,
          height,
          fps,
          frames: totalFrames,
          duration: actualDuration,
        },
        proof: {
          file: path.basename(proofPath),
          bytes: proofStat.size,
          sha256: proofHash,
          tiles: 6,
          sampleFrames: Array.from({ length: 6 }, (_, i) =>
            Math.min(totalFrames - 1, Math.round((i / 5) * (totalFrames - 1))),
          ),
        },
        ...(options.keepFrames
          ? { framesDir: path.basename(framesDir) }
          : {}),
      },
      check: {
        strict,
        ok: check.ok,
        samples: checkResult.samples,
        warnings: checkResult.warnings,
      },
      hashes: {
        sha256: videoHash,
        proofSha256: proofHash,
      },
    };
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);

    const manifestPath = `${base}.manifest.json`;
    const manifestSubjects: ArtifactSubject[] = [
      await artifactSubject(outputDir, outputPath, { name: "video", kind: "video" }),
      await artifactSubject(outputDir, proofPath, { name: "proof", kind: "proof" }),
      await artifactSubject(outputDir, reportPath, { name: "report", kind: "report" }),
    ];
    const manifest: ArtifactManifest = {
      schemaVersion: 1,
      kind: "sceneproof.manifest",
      tool: { name: "sceneproof", version: packageVersion() },
      generatedAt: new Date().toISOString(),
      buildDefinition: {
        sceneSha256: hashJson(scene),
        scene: {
          title: rendered.meta.title ?? null,
          version: rendered.version,
          width,
          height,
          fps,
          duration: rendered.duration,
          entities: rendered.entities.length,
          overlays: rendered.overlays.length,
          tracks: rendered.tracks.length,
          captions: rendered.captions.length,
        },
        options: {
          strict,
          samplesPerSecond,
          width,
          height,
          ...(options.safeArea ? { safeArea: options.safeArea } : {}),
        },
        assets,
      },
      builder: { ...env, ffmpeg: await ffmpegVersion() },
      check: {
        ok: check.ok,
        strict,
        samples: checkResult.samples,
        warnings: checkResult.warnings,
      },
      subjects: manifestSubjects,
    };
    await writeArtifactManifest(manifestPath, manifest);
    const manifestSha256 = await hashFile(manifestPath);

    keepDirectory = Boolean(options.keepFrames);
    progress({ phase: "done", frame: totalFrames, totalFrames });

    return {
      ok: true,
      output: outputPath,
      proof: proofPath,
      report: reportPath,
      manifest: manifestPath,
      manifestSha256,
      width,
      height,
      fps,
      frames: totalFrames,
      duration: actualDuration,
      bytes: videoStat.size,
      sha256: videoHash,
      proofBytes: proofStat.size,
      proofSha256: proofHash,
      check,
      environment: env,
      ...(options.keepFrames ? { framesKept: framesDir } : {}),
    };
  } finally {
    if (!keepDirectory) {
      await rm(framesDir, { recursive: true, force: true }).catch(() => undefined);
    }
    if (session) await session.close();
  }
}


export interface ExportProgress {
  preset: string;
  phase: "check" | "render" | "encode" | "proof" | "report" | "done";
  frame?: number;
  totalFrames?: number;
}

export interface ExportSceneOptions {
  outputDir: string;
  mode?: "stills" | "videos";
  time?: number;
  strict?: boolean;
  samplesPerSecond?: number;
  onProgress?: (progress: ExportProgress) => void;
}

export interface ExportedPresetSummary {
  id: string;
  kind: "still" | "video";
  width: number;
  height: number;
  fps: number;
  safeArea: Scene["exports"][number]["safeArea"];
  output: string;
  bytes: number;
  sha256: string;
  report: string;
  proof?: string;
  proofSha256?: string;
  check: CheckSummary;
}

export interface ExportSceneResult {
  ok: boolean;
  outputDir: string;
  manifest: string;
  manifestSha256: string;
  sceneSha256: string;
  mode: "stills" | "videos";
  presets: ExportedPresetSummary[];
  captions?: { srt: string; vtt: string };
  check: {
    ok: boolean;
    strict: boolean;
    samples: number;
    warnings: Issue[];
  };
}

export async function exportScene(
  scene: Scene,
  sceneDir: string | undefined,
  options: ExportSceneOptions,
): Promise<ExportSceneResult> {
  if (scene.exports.length === 0) {
    throw new Error("Scene has no export presets; add exports with id, width, and height first.");
  }
  const mode = options.mode ?? "stills";
  if (mode === "videos" && options.time !== undefined) {
    throw new Error("Export time applies only to stills mode");
  }
  const outputDir = path.resolve(options.outputDir);
  await mkdir(outputDir, { recursive: true });
  const samplesPerSecond = options.samplesPerSecond ?? 4;
  const strict = options.strict ?? false;
  const progress = options.onProgress ?? (() => undefined);
  const generatedAt = new Date().toISOString();
  if (options.time !== undefined) {
    if (!Number.isFinite(options.time) || options.time < 0 || options.time > scene.duration + 1e-9) {
      throw new Error(`Export time must be between 0 and ${scene.duration}s (got ${options.time})`);
    }
  }
  const presetResults: ExportedPresetSummary[] = [];
  const subjects: ArtifactSubject[] = [];
  const allWarnings: Issue[] = [];
  let totalSamples = 0;
  let environment: RenderEnvironment | undefined;
  const assets = await hashSceneAssets(scene, sceneDir);

  for (const preset of scene.exports) {
    const baseScene = sceneForRender(scene, { width: preset.width, height: preset.height });
    if (mode === "videos") {
      const presetScene = preset.fps === undefined ? baseScene : { ...baseScene, fps: preset.fps };
      const output = path.join(outputDir, `${preset.id}.mp4`);
      const result = await renderVideo(presetScene, sceneDir, {
        output,
        strict,
        samplesPerSecond,
        safeArea: preset.safeArea,
        onProgress: (item) => {
          if (item.phase === "done") return;
          progress({
            preset: preset.id,
            phase: item.phase === "check" || item.phase === "render" || item.phase === "encode" || item.phase === "proof"
              ? item.phase
              : "proof",
            ...(item.frame !== undefined ? { frame: item.frame } : {}),
            ...(item.totalFrames !== undefined ? { totalFrames: item.totalFrames } : {}),
          });
        },
      });
      totalSamples += result.check.samples;
      environment ??= result.check.environment ?? result.environment;
      allWarnings.push(...result.check.warnings);
      presetResults.push({
        id: preset.id,
        kind: "video",
        width: result.width,
        height: result.height,
        fps: result.fps,
        safeArea: preset.safeArea,
        output: result.output,
        bytes: result.bytes,
        sha256: result.sha256,
        report: result.report,
        proof: result.proof,
        proofSha256: result.proofSha256,
        check: result.check,
      });
      subjects.push(
        await artifactSubject(outputDir, result.output, {
          name: `${preset.id}.video`,
          kind: "video",
          metadata: { preset: preset.id, width: result.width, height: result.height, fps: result.fps },
        }),
        await artifactSubject(outputDir, result.proof, {
          name: `${preset.id}.proof`,
          kind: "proof",
          metadata: { preset: preset.id },
        }),
        await artifactSubject(outputDir, result.report, {
          name: `${preset.id}.report`,
          kind: "report",
          metadata: { preset: preset.id },
        }),
        await artifactSubject(outputDir, result.manifest, {
          name: `${preset.id}.manifest`,
          kind: "report",
          metadata: { preset: preset.id },
        }),
      );
    } else {
      const time = Math.min(baseScene.duration, Math.max(0, options.time ?? baseScene.duration / 2));
      const output = path.join(outputDir, `${preset.id}.png`);
      const reportPath = path.join(outputDir, `${preset.id}.report.json`);
      const session = await openSession(baseScene, sceneDir);
      try {
        await session.renderAt(time);
        const rawIssues = await session.check({ safeArea: preset.safeArea });
        for (const issue of rawIssues) {
          if (issue.time === undefined) issue.time = time;
          if (issue.until === undefined) issue.until = issue.time;
        }
        const warnings = aggregateIssues([{ time, issues: rawIssues }]);
        const check: CheckSummary = {
          ok: !strict || warnings.length === 0,
          strict,
          samples: 1,
          errors: [],
          warnings,
          environment: session.environment,
        };
        if (strict && warnings.length > 0) {
          throw new CheckFailure(warnings);
        }
        const png = await session.screenshot();
        await writeFile(output, png);
        const data = await readFile(output);
        const digest = sha256(data);
        const report = {
          tool: { name: "sceneproof", version: packageVersion() },
          generatedAt,
          scene: {
            title: baseScene.meta.title ?? null,
            version: baseScene.version,
            width: preset.width,
            height: preset.height,
            fps: baseScene.fps,
            duration: baseScene.duration,
            entities: baseScene.entities.length,
            overlays: baseScene.overlays.length,
            tracks: baseScene.tracks.length,
            captions: baseScene.captions.length,
          },
          exportPreset: preset,
          environment: {
            ...session.environment,
            ffmpeg: await ffmpegVersion(),
          },
          assets,
          check: {
            strict,
            ok: check.ok,
            samples: check.samples,
            warnings,
          },
          output: {
            file: path.basename(output),
            kind: "still",
            bytes: data.byteLength,
            sha256: digest,
            width: preset.width,
            height: preset.height,
            time,
          },
        };
        await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
        totalSamples += 1;
        environment ??= session.environment;
        allWarnings.push(...warnings);
        presetResults.push({
          id: preset.id,
          kind: "still",
          width: preset.width,
          height: preset.height,
          fps: preset.fps ?? baseScene.fps,
          safeArea: preset.safeArea,
          output,
          bytes: data.byteLength,
          sha256: digest,
          report: reportPath,
          check,
        });
        subjects.push(
          await artifactSubject(outputDir, output, {
            name: `${preset.id}.still`,
            kind: "still",
            metadata: { preset: preset.id, width: preset.width, height: preset.height, time },
          }),
          await artifactSubject(outputDir, reportPath, {
            name: `${preset.id}.report`,
            kind: "report",
            metadata: { preset: preset.id },
          }),
        );
      } finally {
        await session.close();
      }
    }
    progress({ preset: preset.id, phase: "done" });
  }

  let captions: { srt: string; vtt: string } | undefined;
  if (scene.captions.length > 0) {
    const srtPath = path.join(outputDir, "captions.srt");
    const vttPath = path.join(outputDir, "captions.vtt");
    await writeFile(srtPath, toSrt(scene.captions), "utf8");
    await writeFile(vttPath, toVtt(scene.captions), "utf8");
    captions = { srt: srtPath, vtt: vttPath };
    subjects.push(
      await artifactSubject(outputDir, srtPath, {
        name: "captions.srt",
        kind: "subtitles",
        metadata: { cues: scene.captions.length },
      }),
      await artifactSubject(outputDir, vttPath, {
        name: "captions.vtt",
        kind: "subtitles",
        metadata: { cues: scene.captions.length },
      }),
    );
  }

  const sceneSha256 = hashJson(scene);
  const manifestPath = path.join(outputDir, "export.manifest.json");
  const aggregate = aggregateIssues(allWarnings.map((warning) => ({ time: warning.time ?? 0, issues: [warning] })));
  const manifest: ArtifactManifest = {
    schemaVersion: 1,
    kind: "sceneproof.manifest",
    tool: { name: "sceneproof", version: packageVersion() },
    generatedAt,
    buildDefinition: {
      sceneSha256,
      scene: {
        title: scene.meta.title ?? null,
        version: scene.version,
        width: scene.canvas.width,
        height: scene.canvas.height,
        fps: scene.fps,
        duration: scene.duration,
        entities: scene.entities.length,
        overlays: scene.overlays.length,
        tracks: scene.tracks.length,
        captions: scene.captions.length,
      },
      options: {
        mode,
        strict,
        samplesPerSecond,
        ...(options.time !== undefined ? { time: options.time } : {}),
      },
      assets,
      exportPresets: scene.exports.map((preset) => ({
        id: preset.id,
        width: preset.width,
        height: preset.height,
        fps: preset.fps ?? scene.fps,
        safeArea: preset.safeArea,
      })),
    },
    builder: {
      ...(environment ?? {
        sceneproof: packageVersion(),
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        playwright: "unknown",
        browser: "unknown",
        userAgent: "",
        runtime: {
          three: "unknown",
          width: 0,
          height: 0,
          webglVersion: "unknown",
          renderer: "unknown",
          vendor: "unknown",
          maxTextureSize: 0,
        },
      }),
      ffmpeg: await ffmpegVersion(),
    },
    check: {
      ok: !strict || aggregate.length === 0,
      strict,
      samples: totalSamples,
      warnings: aggregate,
    },
    subjects,
  };
  await writeArtifactManifest(manifestPath, manifest);
  const manifestSha256 = await hashFile(manifestPath);

  return {
    ok: !strict || aggregate.length === 0,
    outputDir,
    manifest: manifestPath,
    manifestSha256,
    sceneSha256,
    mode,
    presets: presetResults,
    ...(captions ? { captions } : {}),
    check: {
      ok: !strict || aggregate.length === 0,
      strict,
      samples: totalSamples,
      warnings: aggregate,
    },
  };
}
