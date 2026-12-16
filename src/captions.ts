import type { Caption, CaptionWord } from "./schema.js";

export function normalizeCaptionText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function wrapCaptionText(text: string, maxCharsPerLine: number): string[] {
  const words = normalizeCaptionText(text).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export function captionCps(caption: Pick<Caption, "text" | "start" | "end">): number {
  const duration = caption.end - caption.start;
  if (duration <= 0) return Number.POSITIVE_INFINITY;
  return normalizeCaptionText(caption.text).length / duration;
}

export function activeCaptions(captions: readonly Caption[], time: number): Caption[] {
  return captions.filter((caption) => time >= caption.start && time < caption.end);
}

export function activeWord(caption: Pick<Caption, "words">, time: number): CaptionWord | undefined {
  return caption.words?.find((word) => time >= word.start && time < word.end);
}

function timestamp(seconds: number, separator: "." | ","): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${separator}${String(ms).padStart(3, "0")}`;
}

export function srtTimestamp(seconds: number): string {
  return timestamp(seconds, ",");
}

export function vttTimestamp(seconds: number): string {
  return timestamp(seconds, ".");
}

export function toSrt(captions: readonly Caption[]): string {
  const sorted = [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
  return (
    sorted
      .map((caption, index) => `${index + 1}\n${srtTimestamp(caption.start)} --> ${srtTimestamp(caption.end)}\n${normalizeCaptionText(caption.text)}\n`)
      .join("\n")
  );
}

export function toVtt(captions: readonly Caption[]): string {
  const sorted = [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
  const cues = sorted
    .map((caption) => {
      const identifier = `${caption.id}\n`;
      return `${identifier}${vttTimestamp(caption.start)} --> ${vttTimestamp(caption.end)}\n${normalizeCaptionText(caption.text)}\n`;
    })
    .join("\n");
  return `WEBVTT\n\n${cues}`;
}

export interface ParsedCue {
  id?: string;
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const value = raw.trim().replace(",", ".");
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(value);
  if (!match) throw new Error(`Invalid subtitle timestamp: ${raw}`);
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number((match[4] ?? "0").padEnd(3, "0").slice(0, 3));
  if (minutes >= 60 || seconds >= 60) throw new Error(`Invalid subtitle timestamp: ${raw}`);
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function cleanCueText(lines: string[]): string {
  return normalizeCaptionText(
    lines
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\{\\[^}]+\}/g, ""),
  );
}

function pushCue(cues: ParsedCue[], start: number, end: number, text: string, id?: string): void {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error(`Subtitle cue must have 0 <= start < end (got ${start} to ${end})`);
  }
  if (text.length === 0) throw new Error("Subtitle cue text is empty");
  cues.push({ ...(id ? { id } : {}), start, end, text });
}

function cueBlocks(input: string): string[] {
  return input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

export function parseSrt(input: string): ParsedCue[] {
  const cues: ParsedCue[] = [];
  for (const block of cueBlocks(input)) {
    const lines = block.split("\n").map((line) => line.trim());
    let index = 0;
    let id: string | undefined;
    if (lines[0] !== undefined && /^\d+$/.test(lines[0])) {
      id = `cue-${lines[0]}`;
      index = 1;
    }
    const timing = lines[index];
    if (!timing) continue;
    const match = /^(.+?)\s*-->\s*(\S+)(?:\s+.*)?$/.exec(timing);
    if (!match) throw new Error(`Invalid SRT timing line: ${timing}`);
    pushCue(cues, parseTimestamp(match[1]!), parseTimestamp(match[2]!), cleanCueText(lines.slice(index + 1)), id);
  }
  return cues;
}

export function parseVtt(input: string): ParsedCue[] {
  const cues: ParsedCue[] = [];
  const blocks = cueBlocks(input);
  if (blocks[0]?.split("\n")[0]?.trim() !== "WEBVTT") {
    throw new Error("WebVTT input must start with WEBVTT");
  }
  for (const block of blocks.slice(1)) {
    if (block.startsWith("NOTE") || block.startsWith("STYLE") || block.startsWith("REGION")) continue;
    const lines = block.split("\n").map((line) => line.trim());
    let index = 0;
    let id: string | undefined;
    if (!lines[0]?.includes("-->")) {
      id = lines[0];
      index = 1;
    }
    const timing = lines[index];
    if (!timing) continue;
    const match = /^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/.exec(timing);
    if (!match) throw new Error(`Invalid WebVTT cue timing line: ${timing}`);
    pushCue(cues, parseTimestamp(match[1]!), parseTimestamp(match[2]!), cleanCueText(lines.slice(index + 1)), id);
  }
  return cues;
}

export function parseCaptionFile(input: string, format?: "srt" | "vtt"): ParsedCue[] {
  const kind = format ?? (/^\uFEFF?WEBVTT/.test(input) ? "vtt" : "srt");
  return kind === "vtt" ? parseVtt(input) : parseSrt(input);
}

export function cuesToCaptions(cues: readonly ParsedCue[]): Array<{ id: string; start: number; end: number; text: string }> {
  return cues.map((cue, index) => ({
    id: cue.id && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(cue.id) ? cue.id : `cue-${index + 1}`,
    start: Math.round(cue.start * 1000) / 1000,
    end: Math.round(cue.end * 1000) / 1000,
    text: cue.text,
  }));
}
