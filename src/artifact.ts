import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RenderEnvironment } from "./renderer.js";
import type { Scene } from "./schema.js";
import type { Issue } from "./validate.js";

export const ARTIFACT_MANIFEST_KIND = "sceneproof.manifest";
export const ARTIFACT_MANIFEST_VERSION = 1;

export type ArtifactSubjectKind = "still" | "video" | "proof" | "report" | "subtitles" | "other";

export interface ArtifactSubject {
  name: string;
  kind: ArtifactSubjectKind;
  file: string;
  bytes: number;
  sha256: string;
  mediaType?: string;
  metadata?: Record<string, unknown>;
}

export interface ArtifactAsset {
  file: string;
  bytes?: number;
  sha256?: string;
}

export interface ArtifactManifest {
  schemaVersion: typeof ARTIFACT_MANIFEST_VERSION;
  kind: typeof ARTIFACT_MANIFEST_KIND;
  tool: { name: "sceneproof"; version: string };
  generatedAt: string;
  buildDefinition: {
    sceneSha256: string;
    scene: {
      title: string | null;
      version: number;
      width: number;
      height: number;
      fps: number;
      duration: number;
      entities: number;
      overlays: number;
      tracks: number;
      captions: number;
    };
    options: Record<string, unknown>;
    assets?: ArtifactAsset[];
    exportPresets?: Array<Record<string, unknown>>;
  };
  builder: RenderEnvironment & { ffmpeg?: string };
  check: {
    ok: boolean;
    strict: boolean;
    samples: number;
    warnings: Issue[];
  };
  subjects: ArtifactSubject[];
}

export interface ArtifactSubjectCheck {
  name: string;
  file: string;
  ok: boolean;
  expectedBytes: number;
  actualBytes?: number;
  expectedSha256: string;
  actualSha256?: string;
  reason?: string;
}

export interface ArtifactIssue {
  code: string;
  severity: "error";
  subject?: string;
  message: string;
  hint?: string;
}

export interface ArtifactVerification {
  ok: boolean;
  manifestPath: string;
  manifest?: ArtifactManifest;
  checkedSubjects: number;
  subjects: ArtifactSubjectCheck[];
  issues: ArtifactIssue[];
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export async function hashFileSha256(filePath: string): Promise<string> {
  return sha256(await readFile(filePath));
}

export async function hashSceneAssets(
  scene: Scene,
  sceneDir: string | undefined,
): Promise<ArtifactAsset[]> {
  const sources = [
    ...new Set(
      scene.entities
        .filter((entity) => entity.type === "model")
        .map((entity) => entity.src),
    ),
  ].sort();
  if (sources.length === 0) return [];
  const root = sceneDir === undefined ? undefined : path.resolve(sceneDir);
  const assets: ArtifactAsset[] = [];
  for (const file of sources) {
    if (root === undefined) {
      assets.push({ file });
      continue;
    }
    const absolute = path.resolve(root, file);
    const relative = path.relative(root, absolute);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`Model asset must live inside the scene directory: ${file}`);
    }
    const data = await readFile(absolute);
    assets.push({
      file: relative.split(path.sep).join("/"),
      bytes: data.byteLength,
      sha256: sha256(data),
    });
  }
  return assets;
}

export function mediaTypeForFile(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const types: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".mp4": "video/mp4",
    ".json": "application/json",
    ".srt": "application/x-subrip",
    ".vtt": "text/vtt",
    ".txt": "text/plain",
  };
  return types[ext] ?? "application/octet-stream";
}

export async function artifactSubject(
  manifestDir: string,
  filePath: string,
  input: { name: string; kind: ArtifactSubjectKind; mediaType?: string; metadata?: Record<string, unknown> },
): Promise<ArtifactSubject> {
  const absolute = path.resolve(filePath);
  const relative = path.relative(path.resolve(manifestDir), absolute);
  if (
    relative.length === 0 ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(`Artifact subject must live inside the manifest directory: ${filePath}`);
  }
  const data = await readFile(absolute);
  return {
    name: input.name,
    kind: input.kind,
    file: relative.split(path.sep).join("/"),
    bytes: data.byteLength,
    sha256: sha256(data),
    mediaType: input.mediaType ?? mediaTypeForFile(absolute),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };
}

export async function writeArtifactManifest(manifestPath: string, manifest: ArtifactManifest): Promise<void> {
  await mkdir(path.dirname(path.resolve(manifestPath)), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function isArtifactManifest(value: unknown): value is ArtifactManifest {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.schemaVersion === ARTIFACT_MANIFEST_VERSION &&
    record.kind === ARTIFACT_MANIFEST_KIND &&
    typeof record.tool === "object" &&
    record.tool !== null &&
    typeof record.buildDefinition === "object" &&
    record.buildDefinition !== null &&
    Array.isArray(record.subjects) &&
    record.subjects.every((subject) => {
      if (!subject || typeof subject !== "object") return false;
      const item = subject as Record<string, unknown>;
      return (
        typeof item.name === "string" &&
        typeof item.kind === "string" &&
        typeof item.file === "string" &&
        typeof item.bytes === "number" &&
        typeof item.sha256 === "string" &&
        /^[0-9a-f]{64}$/.test(item.sha256)
      );
    })
  );
}

function issue(code: string, message: string, subject?: string, hint?: string): ArtifactIssue {
  return { code, severity: "error", message, ...(subject ? { subject } : {}), ...(hint ? { hint } : {}) };
}

function verifySubject(manifestDir: string, subject: ArtifactSubject): ArtifactSubjectCheck {
  const base: ArtifactSubjectCheck = {
    name: subject.name,
    file: subject.file,
    ok: false,
    expectedBytes: subject.bytes,
    expectedSha256: subject.sha256,
  };
  if (path.isAbsolute(subject.file) || subject.file.split("/").some((part) => part === "..")) {
    return { ...base, reason: "path_escape" };
  }
  const absolute = path.resolve(manifestDir, subject.file);
  const relative = path.relative(manifestDir, absolute);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { ...base, reason: "path_escape" };
  }
  if (!existsSync(absolute) || !statSync(absolute).isFile()) {
    return { ...base, reason: "missing" };
  }
  const directoryReal = realpathSync(manifestDir);
  const real = realpathSync(absolute);
  if (real !== directoryReal && !real.startsWith(`${directoryReal}${path.sep}`)) {
    return { ...base, reason: "path_escape" };
  }
  const data = readFileSync(real);
  const actualSha256 = sha256(data);
  const actualBytes = data.byteLength;
  const ok = actualBytes === subject.bytes && actualSha256 === subject.sha256;
  return {
    ...base,
    ok,
    actualBytes,
    actualSha256,
    ...(ok ? {} : { reason: actualBytes !== subject.bytes ? "size_mismatch" : "sha256_mismatch" }),
  };
}

export function verifyArtifactObject(
  manifest: ArtifactManifest,
  manifestDir: string,
): { subjects: ArtifactSubjectCheck[]; issues: ArtifactIssue[] } {
  const subjects: ArtifactSubjectCheck[] = [];
  const issues: ArtifactIssue[] = [];
  const seenNames = new Set<string>();
  const directory = path.resolve(manifestDir);
  for (const subject of manifest.subjects) {
    if (seenNames.has(subject.name)) {
      issues.push(issue("artifact.subject_duplicate", `Duplicate manifest subject name "${subject.name}"`, subject.name));
    }
    seenNames.add(subject.name);
    const check = verifySubject(directory, subject);
    subjects.push(check);
    if (!check.ok) {
      const messages: Record<string, string> = {
        path_escape: `Manifest subject "${subject.name}" escapes the manifest directory`,
        missing: `Manifest subject "${subject.name}" is missing: ${subject.file}`,
        size_mismatch: `Manifest subject "${subject.name}" size changed (expected ${subject.bytes}, got ${check.actualBytes})`,
        sha256_mismatch: `Manifest subject "${subject.name}" SHA-256 changed`,
      };
      issues.push(
        issue(
          `artifact.subject_${check.reason ?? "invalid"}`,
          messages[check.reason ?? ""] ?? `Manifest subject "${subject.name}" failed verification`,
          subject.name,
          "Re-render the artifact or restore the file from the original output; the manifest is the source of truth.",
        ),
      );
    }
  }
  if (manifest.subjects.length === 0) {
    issues.push(issue("artifact.no_subjects", "Manifest contains no artifact subjects", undefined, "Record at least one output file in the manifest."));
  }
  return { subjects, issues };
}

export function verifyArtifactManifest(filePath: string): ArtifactVerification {
  const manifestPath = path.resolve(filePath);
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      manifestPath,
      checkedSubjects: 0,
      subjects: [],
      issues: [issue("artifact.manifest_not_found", `Artifact manifest not found: ${manifestPath}`)],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return {
      ok: false,
      manifestPath,
      checkedSubjects: 0,
      subjects: [],
      issues: [issue("artifact.invalid_json", `Artifact manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)],
    };
  }
  if (!isArtifactManifest(raw)) {
    return {
      ok: false,
      manifestPath,
      checkedSubjects: 0,
      subjects: [],
      issues: [issue("artifact.invalid_manifest", "File does not match the SceneProof artifact manifest format")],
    };
  }
  const result = verifyArtifactObject(raw, path.dirname(manifestPath));
  return {
    ok: result.issues.length === 0,
    manifestPath,
    manifest: raw,
    checkedSubjects: result.subjects.length,
    subjects: result.subjects,
    issues: result.issues,
  };
}
