import { applyEase, type EaseName } from "./easing.js";

export type InterpValue = number | readonly number[];

export interface KeyframeLike<T extends InterpValue = InterpValue> {
  t: number;
  value: T;
  ease?: EaseName;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function assertSameShape(a: InterpValue, b: InterpValue): void {
  if (typeof a === "number" || typeof b === "number") {
    if (typeof a !== typeof b) {
      throw new Error("Cannot interpolate between a number and an array");
    }
    return;
  }
  if (a.length !== b.length) {
    throw new Error(`Cannot interpolate vectors of different lengths (${a.length} vs ${b.length})`);
  }
}

export function interpolateValues<T extends InterpValue>(a: T, b: T, t: number): T {
  assertSameShape(a, b);
  if (typeof a === "number" && typeof b === "number") {
    return lerp(a, b, t) as T;
  }
  const va = a as readonly number[];
  const vb = b as readonly number[];
  return va.map((v, i) => lerp(v, vb[i] ?? v, t)) as unknown as T;
}

export function sampleKeys<T extends InterpValue>(
  keys: readonly KeyframeLike<T>[],
  time: number,
): T {
  if (keys.length === 0) {
    throw new Error("Cannot sample an empty keyframe list");
  }
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  if (time <= first.t) return first.value;
  if (time >= last.t) return last.value;

  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (time >= a.t && time < b.t) {
      const span = b.t - a.t;
      const raw = span <= 0 ? 1 : (time - a.t) / span;
      return interpolateValues(a.value, b.value, applyEase(a.ease, raw));
    }
  }
  return last.value;
}
