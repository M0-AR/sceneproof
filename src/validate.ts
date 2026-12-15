import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  MAX_FRAMES,
  SceneSchema,
  type Entity,
  type Scene,
  type TrackProperty,
} from "./schema.js";

export type IssueSeverity = "error" | "warning";

export interface Issue {
  code: string;
  severity: IssueSeverity;
  path?: string;
  message: string;
  hint?: string;
  target?: string;
  time?: number;
  until?: number;
}

export interface ValidateOptions {
  sceneDir?: string;
  checkAssets?: boolean;
}

export interface ValidationResult {
  ok: boolean;
  scene?: Scene;
  issues: Issue[];
}

const TRACK_VALUE_KINDS: Record<TrackProperty, "number" | "vec3" | "scale"> = {
  position: "vec3",
  rotation: "vec3",
  scale: "scale",
  opacity: "number",
  target: "vec3",
  fov: "number",
  x: "number",
  y: "number",
  blur: "number",
};

const GROUP_PROPERTIES = new Set<TrackProperty>(["position", "rotation", "scale"]);
const ENTITY_PROPERTIES = new Set<TrackProperty>(["position", "rotation", "scale", "opacity"]);
const CAMERA_PROPERTIES = new Set<TrackProperty>(["position", "target", "fov"]);
const OVERLAY_PROPERTIES = new Set<TrackProperty>(["x", "y", "opacity", "scale", "blur"]);

const PROPERTY_OWNER_HINT: Record<string, string> = {
  opacity: "mesh, model, particles, and overlay targets",
  target: 'the "camera" target',
  fov: 'the "camera" target',
  x: "overlay targets",
  y: "overlay targets",
  blur: "overlay targets",
};

export function toPointer(parts: readonly PropertyKey[]): string {
  if (parts.length === 0) return "";
  return `/${parts.map((p) => String(p).replace(/~/g, "~0").replace(/\//g, "~1")).join("/")}`;
}

function zodCode(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "invalid_type":
      return "schema.type";
    case "too_small":
      return "schema.too_small";
    case "too_big":
      return "schema.too_big";
    case "unrecognized_keys":
      return "schema.unknown_property";
    case "invalid_value":
      return "schema.invalid_value";
    case "invalid_format":
      return "schema.format";
    case "invalid_union":
      return "schema.invalid_union";
    case "not_multiple_of":
      return "schema.invalid_value";
    default:
      return `schema.${String(issue.code)}`;
  }
}

function flattenZodIssue(issue: z.core.$ZodIssue): Issue[] {
  const basePath = issue.path.map(String);
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => ({
      code: "schema.unknown_property",
      severity: "error" as const,
      path: toPointer([...basePath, key]),
      message: `Unknown property "${key}"`,
      hint: "Remove it or check the spelling against `sceneproof schema`.",
    }));
  }
  if (issue.code === "invalid_union") {
    const nested = issue.errors.flat().flatMap((inner) => flattenZodIssue(inner));
    if (nested.length > 0) {
      const seen = new Set<string>();
      const unique: Issue[] = [];
      for (const item of nested) {
        const key = `${item.path ?? ""}\0${item.message}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(item);
      }
      return unique.slice(0, 6);
    }
  }
  return [
    {
      code: zodCode(issue),
      severity: "error",
      path: toPointer(basePath),
      message: issue.message,
    },
  ];
}

function semanticIssues(scene: Scene, options: ValidateOptions): Issue[] {
  const issues: Issue[] = [];

  if (scene.canvas.width % 2 !== 0 || scene.canvas.height % 2 !== 0) {
    issues.push({
      code: "canvas.odd_dimensions",
      severity: "error",
      path: "/canvas",
      message: `Canvas is ${scene.canvas.width}x${scene.canvas.height}, but both dimensions must be even`,
      hint: "H.264 yuv420p video requires even width and height. Try 1920x1080 or 1280x720.",
    });
  }

  if (scene.duration * scene.fps > MAX_FRAMES) {
    issues.push({
      code: "scene.too_many_frames",
      severity: "error",
      path: "/duration",
      message: `duration ${scene.duration}s at ${scene.fps} fps produces ${Math.round(scene.duration * scene.fps)} frames (limit ${MAX_FRAMES})`,
      hint: "Shorten the duration or lower the frame rate.",
    });
  }

  if (scene.camera.far <= scene.camera.near) {
    issues.push({
      code: "camera.range",
      severity: "error",
      path: "/camera/far",
      message: `camera.far (${scene.camera.far}) must be greater than camera.near (${scene.camera.near})`,
    });
  }

  if (scene.fog && scene.fog.far <= scene.fog.near) {
    issues.push({
      code: "fog.range",
      severity: "error",
      path: "/fog/far",
      message: `fog.far (${scene.fog.far}) must be greater than fog.near (${scene.fog.near})`,
    });
  }

  if (scene.background.type !== "solid") {
    let previous = -Infinity;
    scene.background.stops.forEach((stop, index) => {
      if (stop.at <= previous) {
        issues.push({
          code: "background.stops_order",
          severity: "error",
          path: `/background/stops/${index}/at`,
          message: `Gradient stop ${index} has at=${stop.at}, which is not greater than the previous stop (${previous})`,
          hint: "Order stops from 0 to 1 with strictly increasing `at` values.",
        });
      }
      previous = stop.at;
    });
  }

  (scene.lights ?? []).forEach((light, index) => {
    if (
      light.type !== "ambient" &&
      light.type !== "hemisphere" &&
      light.castShadow &&
      (light.shadowMapSize & (light.shadowMapSize - 1)) !== 0
    ) {
      issues.push({
        code: "light.shadow_map_size",
        severity: "error",
        path: `/lights/${index}/shadowMapSize`,
        message: `shadowMapSize ${light.shadowMapSize} is not a power of two`,
        hint: "Use 512, 1024, 2048, or 4096.",
      });
    }
  });

  const entityById = new Map<string, Entity>();
  const entityIndex = new Map<string, number>();
  const overlayIndex = new Map<string, number>();

  scene.entities.forEach((entity, index) => {
    const pointer = `/entities/${index}/id`;
    if (entity.id === "camera") {
      issues.push({
        code: "id.reserved",
        severity: "error",
        path: pointer,
        message: 'The ID "camera" is reserved for the camera',
        hint: "Rename this entity, for example to `camera-rig` or `hero`.",
      });
    }
    if (entityById.has(entity.id)) {
      issues.push({
        code: "id.duplicate",
        severity: "error",
        path: pointer,
        message: `Duplicate entity ID "${entity.id}"`,
        hint: "Every entity and overlay ID must be unique.",
      });
    } else {
      entityById.set(entity.id, entity);
      entityIndex.set(entity.id, index);
    }
  });

  scene.overlays.forEach((overlay, index) => {
    const pointer = `/overlays/${index}/id`;
    if (overlay.id === "camera") {
      issues.push({
        code: "id.reserved",
        severity: "error",
        path: pointer,
        message: 'The ID "camera" is reserved for the camera',
        hint: "Rename this overlay, for example to `title`.",
      });
    }
    if (entityById.has(overlay.id)) {
      issues.push({
        code: "id.duplicate",
        severity: "error",
        path: pointer,
        message: `Overlay ID "${overlay.id}" is already used by an entity`,
      });
    } else if (overlayIndex.has(overlay.id)) {
      issues.push({
        code: "id.duplicate",
        severity: "error",
        path: pointer,
        message: `Duplicate overlay ID "${overlay.id}"`,
      });
    } else {
      overlayIndex.set(overlay.id, index);
    }
  });

  scene.entities.forEach((entity, index) => {
    if (entity.parent !== undefined) {
      const parentEntity = entityById.get(entity.parent);
      if (entity.parent === entity.id) {
        issues.push({
          code: "entity.parent_self",
          severity: "error",
          path: `/entities/${index}/parent`,
          message: `Entity "${entity.id}" cannot be its own parent`,
        });
      } else if (!parentEntity) {
        issues.push({
          code: "entity.parent_unknown",
          severity: "error",
          path: `/entities/${index}/parent`,
          message: `Parent "${entity.parent}" does not exist`,
          hint: "Reference the `id` of a group entity, or remove `parent`.",
        });
      } else if (parentEntity.type !== "group") {
        issues.push({
          code: "entity.parent_not_group",
          severity: "error",
          path: `/entities/${index}/parent`,
          message: `Parent "${entity.parent}" is a ${parentEntity.type}, not a group`,
          hint: "Only entities with type `group` can be parents.",
        });
      }
    }
  });

  const reportedCycles = new Set<string>();
  scene.entities.forEach((entity, index) => {
    const seen: string[] = [];
    let current: Entity | undefined = entity;
    while (current?.parent !== undefined) {
      seen.push(current.id);
      if (seen.includes(current.parent)) {
        const cycle = seen.slice(seen.indexOf(current.parent));
        const key = [...cycle].sort().join("\0");
        if (!reportedCycles.has(key)) {
          reportedCycles.add(key);
          issues.push({
            code: "entity.parent_cycle",
            severity: "error",
            path: `/entities/${index}/parent`,
            message: `Parent chain forms a cycle: ${cycle.join(" -> ")} -> ${current.parent}`,
            hint: "Remove one of the parent links so the hierarchy is a tree.",
          });
        }
        break;
      }
      current = entityById.get(current.parent);
    }
  });

  const assetsRoot = options.sceneDir ? path.resolve(options.sceneDir) : undefined;
  const shouldCheckAssets = options.checkAssets ?? Boolean(assetsRoot);
  const containmentRoot = assetsRoot ?? path.resolve("/__sceneproof_scene_root__");

  scene.entities.forEach((entity, index) => {
    const pointer = `/entities/${index}`;

    if (entity.type === "mesh" && !Object.hasOwn(scene.materials, entity.material)) {
      issues.push({
        code: "material.missing",
        severity: "error",
        path: `${pointer}/material`,
        message: `Material "${entity.material}" is not defined`,
        hint: `Add "${entity.material}" to \`materials\` or reference an existing material (${Object.keys(scene.materials).join(", ") || "none defined"}).`,
      });
    }

    if (entity.type === "model") {
      const src = entity.src;
      const isAbsoluteOrUrl =
        src.startsWith("/") || src.startsWith("\\") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(src);
      const hasParentTraversal =
        src.includes("\\") || src.includes("\0") || src.includes("?") || src.includes("#");
      const ext = path.extname(src).toLowerCase();
      const resolved = path.resolve(containmentRoot, src);
      const outsideRoot =
        resolved !== containmentRoot && !resolved.startsWith(`${containmentRoot}${path.sep}`);

      if (isAbsoluteOrUrl || hasParentTraversal || outsideRoot) {
        issues.push({
          code: "model.unsafe_path",
          severity: "error",
          path: `${pointer}/src`,
          message: `Model path "${src}" must be a relative path inside the scene directory`,
          hint: 'Use a path such as "assets/product.glb" or "model.glb". URLs and ".." are not allowed.',
        });
      } else if (ext !== ".glb" && ext !== ".gltf") {
        issues.push({
          code: "model.unsupported_format",
          severity: "error",
          path: `${pointer}/src`,
          message: `Model "${src}" has an unsupported format`,
          hint: "Export the model as .glb or .gltf (glTF 2.0).",
        });
      } else if (shouldCheckAssets && assetsRoot) {
        const exists = existsSync(resolved) && statSync(resolved).isFile();
        if (!exists) {
          issues.push({
            code: "asset.missing",
            severity: "error",
            path: `${pointer}/src`,
            message: `Model file "${src}" was not found`,
            hint: `Expected it at ${resolved}. Paths are relative to the scene file directory (${assetsRoot}).`,
          });
        }
      }
    }
  });

  const seenTracks = new Map<string, number>();
  scene.tracks.forEach((track, trackIndex) => {
    const base = `/tracks/${trackIndex}`;
    let kind: "camera" | "entity" | "overlay" | undefined;
    let allowed: Set<TrackProperty> | undefined;

    if (track.target === "camera") {
      kind = "camera";
      allowed = CAMERA_PROPERTIES;
    } else {
      const entity = entityById.get(track.target);
      if (entity) {
        kind = "entity";
        allowed = entity.type === "group" ? GROUP_PROPERTIES : ENTITY_PROPERTIES;
      } else if (overlayIndex.has(track.target)) {
        kind = "overlay";
        allowed = OVERLAY_PROPERTIES;
      }
    }

    if (!kind || !allowed) {
      issues.push({
        code: "track.target_unknown",
        severity: "error",
        path: `${base}/target`,
        message: `Track target "${track.target}" does not exist`,
        hint: 'Use "camera" or the `id` of an entity or overlay.',
      });
    } else if (!allowed.has(track.property)) {
      const generic = track.property === "position" || track.property === "rotation" || track.property === "scale";
      issues.push({
        code: "track.property_unsupported",
        severity: "error",
        path: `${base}/property`,
        message: `Property "${track.property}" cannot be animated on ${kind} target "${track.target}"`,
        hint: generic
          ? `"${track.property}" is available on camera, entity, and overlay targets.`
          : `"${track.property}" is available on ${PROPERTY_OWNER_HINT[track.property] ?? "other targets"}.`,
      });
    }

    const duplicateKey = `${track.target}\0${track.property}`;
    if (seenTracks.has(duplicateKey)) {
      issues.push({
        code: "track.duplicate",
        severity: "error",
        path: `${base}/property`,
        message: `A track already animates "${track.property}" on target "${track.target}"`,
        hint: `Combine the keys into the track at /tracks/${seenTracks.get(duplicateKey)}.`,
      });
    } else {
      seenTracks.set(duplicateKey, trackIndex);
    }

    const expected = TRACK_VALUE_KINDS[track.property];
    let previousTime = -Infinity;
    track.keys.forEach((key, keyIndex) => {
      const keyBase = `${base}/keys/${keyIndex}`;
      if (key.t <= previousTime) {
        issues.push({
          code: "track.time_order",
          severity: "error",
          path: `${keyBase}/t`,
          message: `Keyframe time ${key.t}s is not greater than the previous key (${previousTime}s)`,
          hint: "Keyframe times must be strictly increasing within a track.",
        });
      }
      if (key.t > scene.duration) {
        issues.push({
          code: "track.time_out_of_bounds",
          severity: "error",
          path: `${keyBase}/t`,
          message: `Keyframe time ${key.t}s is after the scene ends at ${scene.duration}s`,
          hint: "Keep every keyframe between 0 and the scene duration.",
        });
      }
      previousTime = key.t;

      const isVec = Array.isArray(key.value);
      if (expected === "number" && isVec) {
        issues.push({
          code: "track.value_type",
          severity: "error",
          path: `${keyBase}/value`,
          message: `Property "${track.property}" expects a number, not [x, y, z]`,
          hint: `Example: "value": 1.5`,
        });
      } else if (expected === "vec3" && !isVec) {
        issues.push({
          code: "track.value_type",
          severity: "error",
          path: `${keyBase}/value`,
          message: `Property "${track.property}" expects [x, y, z], not a single number`,
          hint: `Example: "value": [0, 1, 2]`,
        });
      }
    });
  });

  return issues;
}

function mapZodIssues(error: z.ZodError): Issue[] {
  const issues: Issue[] = [];
  for (const issue of error.issues) {
    issues.push(...flattenZodIssue(issue));
  }
  return issues;
}

export function validateScene(input: unknown, options: ValidateOptions = {}): ValidationResult {
  const parsed = SceneSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, issues: mapZodIssues(parsed.error) };
  }

  const issues = semanticIssues(parsed.data, options);
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, scene: parsed.data, issues: [] };
}

export interface LoadedScene {
  ok: boolean;
  file?: string;
  sceneDir?: string;
  raw?: unknown;
  scene?: Scene;
  issues: Issue[];
}

export function loadSceneFile(filePath: string, options: { checkAssets?: boolean } = {}): LoadedScene {
  const absolute = path.resolve(filePath);
  if (!existsSync(absolute)) {
    return {
      ok: false,
      file: absolute,
      issues: [
        {
          code: "scene.not_found",
          severity: "error",
          message: `Scene file not found: ${absolute}`,
          hint: "Check the path or pass an existing scene JSON file.",
        },
      ],
    };
  }

  let text: string;
  try {
    text = readFileSync(absolute, "utf8");
  } catch (error) {
    return {
      ok: false,
      file: absolute,
      issues: [
        {
          code: "scene.unreadable",
          severity: "error",
          message: `Could not read scene file: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      file: absolute,
      issues: [
        {
          code: "scene.invalid_json",
          severity: "error",
          message: `Scene file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
          hint: "Fix the JSON syntax. Beware of trailing commas and unescaped quotes.",
        },
      ],
    };
  }

  const sceneDir = path.dirname(absolute);
  const result = validateScene(raw, {
    sceneDir,
    checkAssets: options.checkAssets ?? true,
  });
  return {
    ok: result.ok,
    file: absolute,
    sceneDir,
    raw,
    scene: result.scene,
    issues: result.issues,
  };
}

export function formatIssue(issue: Issue): string {
  const location = issue.path ? ` at ${issue.path}` : "";
  const hint = issue.hint ? `\n    hint: ${issue.hint}` : "";
  return `${issue.severity.toUpperCase()} [${issue.code}]${location}: ${issue.message}${hint}`;
}

