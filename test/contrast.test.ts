import { describe, expect, it } from "vitest";
import { compositeOver, contrastRatio, minimumContrast, parseCssColor, relativeLuminance } from "../src/contrast.js";

describe("contrast", () => {
  it("parses hex and rgb colors and composites alpha", () => {
    expect(parseCssColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("#10182080")).toMatchObject({ r: 16, g: 24, b: 32 });
    expect(parseCssColor("rgba(10, 20, 30, 0.5)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(compositeOver({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0 })).toEqual({ r: 127.5, g: 127.5, b: 127.5 });
  });

  it("computes WCAG luminance and contrast thresholds", () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 5);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBe(1);
    expect(minimumContrast(16, 400)).toBe(4.5);
    expect(minimumContrast(32, 400)).toBe(3);
    expect(minimumContrast(20, 700)).toBe(3);
  });
});
