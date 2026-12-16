import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { RuntimeProbe } from "./probe.js";
import { IdSchema, type Scene } from "./schema.js";
import { zodIssues, type Issue } from "./validate.js";

const DuringSchema = z.tuple([z.number().min(0), z.number().min(0)]);

export const VisibleExpectationSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("visible"),
  target: IdSchema,
  during: DuringSchema.optional(),
});

export const HiddenExpectationSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("hidden"),
  target: IdSchema,
  during: DuringSchema.optional(),
});

export const StaysInFrameExpectationSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("staysInFrame"),
  target: IdSchema,
  during: DuringSchema.optional(),
});

export const AppearsBeforeExpectationSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("appearsBefore"),
  first: IdSchema,
  then: IdSchema,
});

export const MovesExpectationSchema = z.strictObject({
  id: IdSchema,
  type: z.literal("moves"),
  target: IdSchema,
  axis: z.enum(["x", "y", "z"]),
  minDelta: z.number(),
  during: DuringSchema.optional(),
});

export const ExpectationSchema = z.discriminatedUnion("type", [
  VisibleExpectationSchema,
  HiddenExpectationSchema,
  StaysInFrameExpectationSchema,
  AppearsBeforeExpectationSchema,
  MovesExpectationSchema,
]);

export const ExpectationsFileSchema = z.strictObject({
  version: z.literal(1),
  expectations: z.array(ExpectationSchema).min(1).max(200),
});

export type Expectation = z.infer<typeof ExpectationSchema>;
export type ExpectationsFile = z.infer<typeof ExpectationsFileSchema>;
export type ExpectationType = Expectation["type"];

export interface ValidateExpectationsResult {
  ok: boolean;
  expectations?: ExpectationsFile;
  issues: Issue[];
}

function expectationIssues(issues: Issue[]): Issue[] {
  return issues.map((issue) => ({ ...issue, document: "expectations" as const }));
}

export function validateExpectations(input: unknown, scene: Scene): ValidateExpectationsResult {
  const parsed = ExpectationsFileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: expectationIssues(zodIssues(parsed.error)) };
  const file = parsed.data;
  const entities = new Map(scene.entities.map((entity) => [entity.id, entity] as const));
  const overlays = new Map(scene.overlays.map((overlay) => [overlay.id, overlay] as const));
  const captions = new Map(scene.captions.map((caption) => [caption.id, caption] as const));
  const available = [...entities.keys(), ...overlays.keys(), ...captions.keys()].slice(0, 8).join(", ");
  const issues: Issue[] = [];
  const seen = new Set<string>();

  const checkTarget = (index: number, field: string, value: string, mode: "frame" | "moves"): void => {
    const pointer = `/expectations/${index}/${field}`;
    const entity = entities.get(value);
    const overlay = overlays.get(value);
    const caption = captions.get(value);
    if (!entity && !overlay && !caption) {
      issues.push({
        code: "expectation.target_unknown",
        severity: "error",
        path: pointer,
        message: `Target "${value}" does not exist in the scene`,
        hint:
          available.length > 0
            ? `Use an entity or overlay id such as ${available}.`
            : "Add an entity or overlay to the scene first.",
      });
      return;
    }
    if (mode === "frame") {
      if (entity && entity.type === "group") {
        issues.push({
          code: "expectation.target_unsupported",
          severity: "error",
          path: pointer,
          message: `Entity "${value}" is a group, which has no visibility of its own`,
          hint: "Target an overlay, caption, mesh, model, or particles entity instead.",
        });
      }
      return;
    }
    if (!entity) {
      issues.push({
        code: "expectation.target_unsupported",
        severity: "error",
        path: pointer,
        message: `Target "${value}" is an overlay or caption, not an entity`,
        hint: "moves measures 3D entity positions; use visible, hidden, or staysInFrame for overlays and captions.",
      });
    }
  };

  const checkDuring = (index: number, during: [number, number] | undefined): void => {
    if (!during) return;
    const [start, end] = during;
    const pointer = `/expectations/${index}/during`;
    if (start >= end) {
      issues.push({
        code: "expectation.window_order",
        severity: "error",
        path: pointer,
        message: `Window [${start}, ${end}] must have a start time before its end time`,
        hint: "Set the first number lower than the second, for example [0.5, 2].",
      });
    } else if (end > scene.duration + 1e-9) {
      issues.push({
        code: "expectation.window_out_of_bounds",
        severity: "error",
        path: `${pointer}/1`,
        message: `Window end ${end}s is after the scene ends at ${scene.duration}s`,
        hint: `Keep both window times between 0 and ${scene.duration}.`,
      });
    }
  };

  file.expectations.forEach((expectation, index) => {
    if (seen.has(expectation.id)) {
      issues.push({
        code: "expectation.id_duplicate",
        severity: "error",
        path: `/expectations/${index}/id`,
        message: `Duplicate expectation id "${expectation.id}"`,
        hint: "Give every expectation a unique id so results are easy to reference.",
      });
    } else {
      seen.add(expectation.id);
    }
    if (expectation.type === "appearsBefore") {
      checkTarget(index, "first", expectation.first, "frame");
      checkTarget(index, "then", expectation.then, "frame");
      if (expectation.first === expectation.then) {
        issues.push({
          code: "expectation.same_target",
          severity: "error",
          path: `/expectations/${index}/then`,
          message: `"first" and "then" both point to "${expectation.first}"`,
          hint: "Choose two different targets.",
        });
      }
      return;
    }
    checkTarget(index, "target", expectation.target, expectation.type === "moves" ? "moves" : "frame");
    checkDuring(index, expectation.during);
  });

  if (issues.length > 0) return { ok: false, issues: expectationIssues(issues) };
  return { ok: true, expectations: file, issues: [] };
}

export interface LoadedExpectations {
  ok: boolean;
  file?: string;
  expectations?: ExpectationsFile;
  issues: Issue[];
}

export function loadExpectationsFile(filePath: string, scene: Scene): LoadedExpectations {
  const absolute = path.resolve(filePath);
  if (!existsSync(absolute)) {
    return {
      ok: false,
      file: absolute,
      issues: [
        {
          code: "expectations.not_found",
          severity: "error",
          message: `Expectations file not found: ${absolute}`,
          hint: "Check the path or pass an existing expectations JSON file.",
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
          code: "expectations.unreadable",
          severity: "error",
          message: `Could not read expectations file: ${error instanceof Error ? error.message : String(error)}`,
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
          code: "expectations.invalid_json",
          severity: "error",
          message: `Expectations file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
          hint: "Fix the JSON syntax. Beware of trailing commas and unescaped quotes.",
        },
      ],
    };
  }

  const result = validateExpectations(raw, scene);
  return {
    ok: result.ok,
    file: absolute,
    ...(result.expectations ? { expectations: result.expectations } : {}),
    issues: result.issues,
  };
}

export interface FrameTracePoint {
  t: number;
  present: boolean;
  inFrame: boolean;
  visible: boolean;
}

export interface MoveTracePoint {
  t: number;
  value: number;
}

export interface OrderTracePoint {
  t: number;
  first: boolean;
  then: boolean;
}

export type ExpectationTracePoint = FrameTracePoint | MoveTracePoint | OrderTracePoint;

export interface ExpectationResult {
  id: string;
  type: ExpectationType;
  ok: boolean;
  expected: string;
  actual: string;
  hint?: string;
  trace: ExpectationTracePoint[];
}

const EPSILON = 1e-9;

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function fmtNum(value: number): string {
  return String(round(value));
}

function fmtTime(value: number): string {
  return `${fmtNum(value)}s`;
}

function rangeLabel(start: number, end: number): string {
  return `${fmtNum(start)}-${fmtTime(end)}`;
}

function listTimes(times: number[], limit = 4): string {
  const shown = times.slice(0, limit).map(fmtTime).join(", ");
  return times.length > limit ? `${shown} (+${times.length - limit} more)` : shown;
}

interface Observation {
  time: number;
  present: boolean;
  inFrame: boolean;
  visible: boolean;
  position: [number, number, number] | null;
}

function observe(probe: RuntimeProbe, target: string): Observation | undefined {
  const overlay = probe.overlays.find((item) => item.id === target);
  if (overlay) {
    return {
      time: probe.time,
      present: overlay.present,
      inFrame: overlay.inFrame,
      visible: overlay.visible,
      position: null,
    };
  }
  const caption = probe.captions?.find((item) => item.id === target);
  if (caption) {
    return {
      time: probe.time,
      present: caption.present,
      inFrame: caption.inFrame,
      visible: caption.visible,
      position: null,
    };
  }
  const entity = probe.entities.find((item) => item.id === target);
  if (entity) {
    return {
      time: probe.time,
      present: entity.present,
      inFrame: entity.inFrame,
      visible: entity.visible,
      position: entity.position,
    };
  }
  return undefined;
}

function framesFor(
  probes: RuntimeProbe[],
  target: string,
  start: number,
  end: number,
): Observation[] {
  const samples: Observation[] = [];
  for (const probe of probes) {
    if (probe.time < start - EPSILON || probe.time > end + EPSILON) continue;
    const observation = observe(probe, target);
    if (observation) samples.push(observation);
  }
  return samples;
}

function frameTrace(samples: Observation[]): FrameTracePoint[] {
  return samples.map((sample) => ({
    t: round(sample.time),
    present: sample.present,
    inFrame: sample.inFrame,
    visible: sample.visible,
  }));
}

function result(
  expectation: Expectation,
  ok: boolean,
  expected: string,
  actual: string,
  trace: ExpectationTracePoint[],
  hint?: string,
): ExpectationResult {
  return {
    id: expectation.id,
    type: expectation.type,
    ok,
    expected,
    actual,
    ...(hint ? { hint } : {}),
    trace,
  };
}

function evaluateVisible(
  expectation: Extract<Expectation, { type: "visible" }>,
  scene: Scene,
  probes: RuntimeProbe[],
): ExpectationResult {
  const window = expectation.during ?? [0, scene.duration];
  const samples = framesFor(probes, expectation.target, window[0], window[1]);
  const expected = `"${expectation.target}" visible throughout ${rangeLabel(window[0], window[1])}`;
  const trace = frameTrace(samples);
  if (samples.length === 0) {
    return result(expectation, false, expected, `no samples for "${expectation.target}" in this window`, trace);
  }
  const failures = samples.filter((sample) => !sample.visible).map((sample) => sample.time);
  if (failures.length === 0) {
    return result(expectation, true, expected, `visible at all ${samples.length} samples`, trace);
  }
  return result(
    expectation,
    false,
    expected,
    `not visible at ${listTimes(failures)}`,
    trace,
    `Keep "${expectation.target}" on screen for the whole window; check its opacity track and position.`,
  );
}

function evaluateHidden(
  expectation: Extract<Expectation, { type: "hidden" }>,
  scene: Scene,
  probes: RuntimeProbe[],
): ExpectationResult {
  const window = expectation.during ?? [0, scene.duration];
  const samples = framesFor(probes, expectation.target, window[0], window[1]);
  const expected = `"${expectation.target}" hidden throughout ${rangeLabel(window[0], window[1])}`;
  const trace = frameTrace(samples);
  if (samples.length === 0) {
    return result(expectation, false, expected, `no samples for "${expectation.target}" in this window`, trace);
  }
  const failures = samples.filter((sample) => sample.visible).map((sample) => sample.time);
  if (failures.length === 0) {
    return result(expectation, true, expected, `hidden at all ${samples.length} samples`, trace);
  }
  return result(
    expectation,
    false,
    expected,
    `visible at ${listTimes(failures)}`,
    trace,
    `Fade or move "${expectation.target}" out of frame earlier, or narrow the window.`,
  );
}

function evaluateStaysInFrame(
  expectation: Extract<Expectation, { type: "staysInFrame" }>,
  scene: Scene,
  probes: RuntimeProbe[],
): ExpectationResult {
  const window = expectation.during ?? [0, scene.duration];
  const samples = framesFor(probes, expectation.target, window[0], window[1]);
  const expected = `"${expectation.target}" in frame whenever present during ${rangeLabel(window[0], window[1])}`;
  const trace = frameTrace(samples);
  if (samples.length === 0) {
    return result(expectation, false, expected, `no samples for "${expectation.target}" in this window`, trace);
  }
  const outside = samples.filter((sample) => sample.present && !sample.inFrame).map((sample) => sample.time);
  if (outside.length === 0) {
    const presentCount = samples.filter((sample) => sample.present).length;
    return result(expectation, true, expected, `in frame at all ${presentCount} present samples`, trace);
  }
  return result(
    expectation,
    false,
    expected,
    `out of frame at ${listTimes(outside)}`,
    trace,
    `Adjust the camera or the "${expectation.target}" position so it stays inside the frame while present.`,
  );
}

function evaluateAppearsBefore(
  expectation: Extract<Expectation, { type: "appearsBefore" }>,
  probes: RuntimeProbe[],
): ExpectationResult {
  const { first, then } = expectation;
  const firstVisible: boolean[] = [];
  const thenVisible: boolean[] = [];
  let firstAt: number | undefined;
  let thenAt: number | undefined;
  for (const probe of probes) {
    const a = observe(probe, first)?.visible ?? false;
    const b = observe(probe, then)?.visible ?? false;
    firstVisible.push(a);
    thenVisible.push(b);
    if (a && firstAt === undefined) firstAt = probe.time;
    if (b && thenAt === undefined) thenAt = probe.time;
  }
  const trace: OrderTracePoint[] = probes.map((probe, index) => ({
    t: round(probe.time),
    first: firstVisible[index]!,
    then: thenVisible[index]!,
  }));
  const expected = `"${first}" appears before "${then}"`;
  if (firstAt === undefined) {
    return result(
      expectation,
      false,
      expected,
      `"${first}" never becomes visible`,
      trace,
      `Keep "${first}" visible for at least one sampled moment within the scene duration.`,
    );
  }
  if (thenAt === undefined) {
    return result(
      expectation,
      false,
      expected,
      `"${then}" never becomes visible`,
      trace,
      `Keep "${then}" visible for at least one sampled moment within the scene duration.`,
    );
  }
  const actual = `"${first}" first visible at ${fmtTime(firstAt)}, "${then}" at ${fmtTime(thenAt)}`;
  if (firstAt < thenAt - EPSILON) return result(expectation, true, expected, actual, trace);
  if (Math.abs(firstAt - thenAt) <= EPSILON) {
    return result(
      expectation,
      false,
      expected,
      `both first visible at ${fmtTime(firstAt)}`,
      trace,
      `Show "${first}" at least one sample earlier than "${then}".`,
    );
  }
  return result(
    expectation,
    false,
    expected,
    actual,
    trace,
    `Show "${first}" earlier or "${then}" later so "${first}" appears first.`,
  );
}

function evaluateMoves(
  expectation: Extract<Expectation, { type: "moves" }>,
  scene: Scene,
  probes: RuntimeProbe[],
): ExpectationResult {
  const window = expectation.during ?? [0, scene.duration];
  const samples = framesFor(probes, expectation.target, window[0], window[1]);
  const axisIndex = expectation.axis === "x" ? 0 : expectation.axis === "y" ? 1 : 2;
  const points: { time: number; value: number }[] = [];
  for (const sample of samples) {
    if (!sample.position) continue;
    points.push({ time: sample.time, value: sample.position[axisIndex] });
  }
  const expected = `"${expectation.target}" moves ${expectation.axis} by at least ${fmtNum(expectation.minDelta)} during ${rangeLabel(window[0], window[1])}`;
  const trace: MoveTracePoint[] = points.map((point) => ({ t: round(point.time), value: round(point.value) }));
  if (points.length < 2) {
    return result(
      expectation,
      false,
      expected,
      `not enough samples with position data for "${expectation.target}" in this window`,
      trace,
    );
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const delta = last.value - first.value;
  const pass =
    expectation.minDelta >= 0
      ? delta >= expectation.minDelta - 1e-6
      : delta <= expectation.minDelta + 1e-6;
  const actual = `${expectation.axis} changed by ${fmtNum(delta)} (${fmtNum(first.value)} -> ${fmtNum(last.value)})`;
  if (pass) return result(expectation, true, expected, actual, trace);
  return result(
    expectation,
    false,
    expected,
    actual,
    trace,
    `Animate the "${expectation.axis}" position track on "${expectation.target}" by at least ${fmtNum(expectation.minDelta)} between ${rangeLabel(window[0], window[1])}.`,
  );
}

export function evaluateExpectations(
  scene: Scene,
  file: ExpectationsFile,
  probes: RuntimeProbe[],
): ExpectationResult[] {
  const ordered = [...probes].sort((a, b) => a.time - b.time);
  return file.expectations.map((expectation) => {
    switch (expectation.type) {
      case "visible":
        return evaluateVisible(expectation, scene, ordered);
      case "hidden":
        return evaluateHidden(expectation, scene, ordered);
      case "staysInFrame":
        return evaluateStaysInFrame(expectation, scene, ordered);
      case "appearsBefore":
        return evaluateAppearsBefore(expectation, ordered);
      case "moves":
        return evaluateMoves(expectation, scene, ordered);
    }
  });
}
