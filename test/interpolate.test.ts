import { describe, expect, it } from "vitest";
import { EASE_NAMES, applyEase } from "../src/shared/easing.js";
import { interpolateValues, sampleKeys, type InterpValue, type KeyframeLike } from "../src/shared/interpolate.js";

describe("easing", () => {
  it("maps endpoints to 0 and 1 for every named easing", () => {
    for (const name of EASE_NAMES) {
      expect(applyEase(name, 0)).toBeCloseTo(0, 6);
      expect(applyEase(name, 1)).toBeCloseTo(1, 6);
    }
  });

  it("clamps input outside the unit interval", () => {
    expect(applyEase("easeInQuad", -1)).toBe(0);
    expect(applyEase("easeInQuad", 2)).toBe(1);
    expect(applyEase(undefined, 0.5)).toBe(0.5);
  });

  it("matches known cubic values", () => {
    expect(applyEase("easeInCubic", 0.5)).toBeCloseTo(0.125, 6);
    expect(applyEase("easeOutCubic", 0.5)).toBeCloseTo(0.875, 6);
    expect(applyEase("easeInOutCubic", 0.5)).toBeCloseTo(0.5, 6);
  });
});

describe("interpolation", () => {
  it("interpolates numbers and vectors", () => {
    expect(interpolateValues(2, 6, 0.25)).toBe(3);
    expect(interpolateValues([0, 10, -2] as const, [4, 20, 2] as const, 0.5)).toEqual([2, 15, 0]);
  });

  it("rejects mismatched value shapes", () => {
    expect(() => interpolateValues<InterpValue>(1, [1, 2, 3] as const, 0.5)).toThrow(/number and an array/);
    expect(() => interpolateValues<InterpValue>([1, 2] as const, [1, 2, 3] as const, 0.5)).toThrow(/different lengths/);
  });

  it("holds values before the first key and after the last key", () => {
    const keys: KeyframeLike<readonly number[]>[] = [
      { t: 1, value: [0, 0] },
      { t: 2, value: [10, 20] },
    ];
    expect(sampleKeys(keys, 0)).toEqual([0, 0]);
    expect(sampleKeys(keys, 1)).toEqual([0, 0]);
    expect(sampleKeys(keys, 1.5)).toEqual([5, 10]);
    expect(sampleKeys(keys, 2)).toEqual([10, 20]);
    expect(sampleKeys(keys, 99)).toEqual([10, 20]);
  });

  it("applies easing from the segment's starting key", () => {
    const keys = [
      { t: 0, value: 0, ease: "easeInQuad" as const },
      { t: 1, value: 10 },
      { t: 2, value: 20, ease: "linear" as const },
    ];
    expect(sampleKeys(keys, 0.5)).toBe(2.5);
    expect(sampleKeys(keys, 1.5)).toBe(15);
  });

  it("throws for an empty keyframe list", () => {
    expect(() => sampleKeys([], 1)).toThrow(/empty/);
  });
});
