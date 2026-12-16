import { describe, expect, it } from "vitest";
import { cuesToCaptions, parseCaptionFile, parseSrt, parseVtt, toSrt, toVtt, wrapCaptionText } from "../src/captions.js";
import { fixDocuments } from "../src/fix.js";
import { validateScene } from "../src/validate.js";

const captionBase = {
  duration: 6,
  captions: [
    {
      id: "c1",
      start: 0,
      end: 2,
      text: "Launch day starts now",
      words: [
        { text: "Launch", start: 0, end: 0.5 },
        { text: "day", start: 0.5, end: 1 },
        { text: "starts", start: 1, end: 1.5 },
        { text: "now", start: 1.5, end: 2 },
      ],
    },
  ],
};

describe("captions", () => {
  it("parses SRT and WebVTT cues into scene captions", () => {
    const srt = "1\n00:00:01,000 --> 00:00:02,500\nHello <i>there</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line\nwrapped\n";
    const srtCues = parseSrt(srt);
    expect(srtCues).toEqual([
      { id: "cue-1", start: 1, end: 2.5, text: "Hello there" },
      { id: "cue-2", start: 3, end: 4, text: "Second line wrapped" },
    ]);
    const vtt = "WEBVTT\n\nNOTE comment\n\nintro\n00:01.000 --> 00:02.000 align:start\nFirst cue\n\n00:00:03.000 --> 00:00:04.000\nSecond cue\n";
    const vttCues = parseVtt(vtt);
    expect(vttCues).toEqual([
      { id: "intro", start: 1, end: 2, text: "First cue" },
      { start: 3, end: 4, text: "Second cue" },
    ]);
    expect(parseCaptionFile(srt)).toEqual(srtCues);
    expect(cuesToCaptions(vttCues)).toEqual([
      { id: "intro", start: 1, end: 2, text: "First cue" },
      { id: "cue-2", start: 3, end: 4, text: "Second cue" },
    ]);
    expect(() => parseSrt("1\n00:00:02,000 --> 00:00:01,000\nBackwards\n")).toThrow(/start < end/);
    expect(() => parseVtt("not vtt")).toThrow(/WEBVTT/);
  });

  it("wraps text and exports deterministic SRT and WebVTT", () => {
    expect(wrapCaptionText("one two three four", 9)).toEqual(["one two", "three", "four"]);
    const scene = validateScene(captionBase);
    expect(scene.ok).toBe(true);
    const captions = scene.scene!.captions;
    expect(toSrt(captions)).toContain("1\n00:00:00,000 --> 00:00:02,000\nLaunch day starts now\n");
    expect(toVtt(captions)).toContain("WEBVTT\n\nc1\n00:00:00.000 --> 00:00:02.000\nLaunch day starts now\n");
  });

  it("validates word timing, overlap, and guideline warnings", () => {
    const badWords = validateScene({
      duration: 5,
      captions: [
        {
          id: "c1",
          start: 0,
          end: 2,
          text: "Hello world",
          words: [
            { text: "Hello", start: 0, end: 1.5 },
            { text: "there", start: 1, end: 1.8 },
          ],
        },
      ],
    });
    expect(badWords.issues.map((issue) => issue.code)).toContain("caption.words_order");
    expect(badWords.issues.map((issue) => issue.code)).toContain("caption.words_mismatch");

    const overlap = validateScene({
      duration: 5,
      captions: [
        { id: "c1", start: 0, end: 3, text: "One" },
        { id: "c2", start: 2, end: 4, text: "Two" },
      ],
    });
    expect(overlap.ok).toBe(false);
    expect(overlap.issues.map((issue) => issue.code)).toContain("caption.overlap");

    const guidelines = validateScene({
      duration: 5,
      captions: [
        {
          id: "fast",
          start: 0,
          end: 0.5,
          text: "This subtitle is much too long and far too fast for viewers to comfortably read in half a second",
        },
      ],
    });
    expect(guidelines.ok).toBe(false);
    expect(guidelines.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["caption.cps", "caption.lines", "caption.min_duration"]),
    );
  });

  it("validates export presets and safe-area entity references", () => {
    const scene = validateScene({
      duration: 2,
      entities: [{ type: "mesh", id: "hero", geometry: { type: "sphere" }, material: "m" }],
      materials: { m: {} },
      exports: [
        {
          id: "odd",
          width: 1281,
          height: 720,
          safeArea: { entityIds: ["hero"] },
        },
        {
          id: "bad",
          width: 1280,
          height: 720,
          safeArea: { entityIds: ["missing"] },
        },
      ],
    });
    expect(scene.ok).toBe(false);
    const codes = scene.issues.map((issue) => issue.code);
    expect(codes).toContain("export.odd_dimensions");
    expect(codes).toContain("export.unknown_entity");
  });

  it("auto-fixes unknown properties and export dimensions", () => {
    const result = fixDocuments({
      duration: 2,
      typo: true,
      exports: [{ id: "wide", width: 1281, height: 721 }],
    });
    expect(result.ok).toBe(true);
    expect(result.applied).toHaveLength(3);
    expect(result.scene).toEqual({
      duration: 2,
      exports: [{ id: "wide", width: 1280, height: 720 }],
    });
    const validated = validateScene(result.scene);
    expect(validated.scene?.exports[0]?.safeArea).toEqual({
      top: 0.05,
      right: 0.05,
      bottom: 0.05,
      left: 0.05,
      entityIds: [],
    });
    expect(result.beforeSha256.scene).not.toBe(result.afterSha256.scene);
  });
});
