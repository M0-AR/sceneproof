# SceneProof

[![License: MIT](https://img.shields.io/badge/license-MIT-4fd1ff.svg)](LICENSE)
[![Node.js 22.18+](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](package.json)
[![No Native Build](https://img.shields.io/badge/native%20build-not%20required-8b7bff.svg)](#requirements)
[![MCP Ready](https://img.shields.io/badge/MCP-stdio-ff7ac2.svg)](#mcp-server)
[![Tests: 74 passing](https://img.shields.io/badge/tests-74%20passing-brightgreen.svg)](REPORT.md)

**Turn a JSON scene into a proven PNG still or H.264 MP4 — validated, checked in a real browser, verified against your brief, exported with captions and safe-area presets, edited with transactional JSON Patch, and shipped with a six-frame proof sheet, a machine-readable report, a verifiable artifact manifest, and SHA-256 hashes.**

[Live demo](https://m0-ar.github.io/sceneproof/) · [Verification report](REPORT.md) · [Scene schema](docs/assets/scene.schema.json) · [Contributing](CONTRIBUTING.md) · [License](LICENSE)

![SceneProof rendering the AURA One launch example](docs/media/launch.gif)

---

## Executive summary

Every AI-generated video needs trust. SceneProof is a local-first 3D motion renderer that turns one strict JSON document into a verified PNG still or H.264 MP4, then proves what was produced: a six-frame proof sheet, a JSON report, the exact runtime environment, SHA-256 hashes of the video and proof sheet, and a manifest that `verify-artifact` can recheck later.

It also covers the rest of a real launch-video loop. Export presets render square, vertical, or custom formats with safe-area margins and protected entities; timed captions are burned into video and exported or imported as SRT/VTT; RFC 6902 JSON Patch updates a scene transactionally with validation and rollback after every step; and `fix` applies structured `suggestedPatch` repairs automatically. Writes stay local, file paths are confined, and the whole workflow is exposed through the CLI, twelve MCP tools, and the TypeScript API.

It is built for the agent era — a CLI, a Model Context Protocol (MCP) server, and a TypeScript API — but it is just as useful to a solo creator or a small team. There is no Rust toolchain, no native GPU requirement, no account, no cloud upload, and no arbitrary scene code. Validation catches mistakes before a browser opens; runtime checks catch text clipping, overlapping titles, low contrast, safe-area intrusions, caption problems, and entities leaving the camera before a single video frame is encoded; brief-driven verification compares written expectations — “headline appears before subtitle”, “the hero rises while in frame” — against the sampled timeline and reports expected versus actual with a per-sample trace.

**Who it is for:** people and agents who need a repeatable, inspectable render loop for a single declarative 3D product or launch video — not a general motion-design suite.

**What you get:** one command for a validated, checked, encoded video — plus the evidence to prove it is the video you asked for.

---

## Table of contents

- [Live demo](#live-demo)
- [🌱 Beginner guide — read this and you are a professional](#beginner-guide)
- [What SceneProof does](#what-sceneproof-does)
- [Features](#features)
- [Requirements and install](#requirements-and-install)
- [Quick start](#quick-start)
- [Agent quick reference](#agent-quick-reference)
- [CLI reference](#cli-reference)
- [The scene language](#the-scene-language)
- [MCP server](#mcp-server)
- [TypeScript API](#typescript-api)
- [Architecture](#architecture)
- [Verification and evidence](#verification-and-evidence)
- [Comparison](#comparison)
- [Limitations and non-goals](#limitations-and-non-goals)
- [FAQ](#faq)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and acknowledgements](#license-and-acknowledgements)

---

## Live demo

**https://m0-ar.github.io/sceneproof/**

The live demo is the real product running in your browser — not a recording:

- **Studio** — inspect the AURA One scene, scrub the timeline, switch shots, run a runtime check, and export a live still.
- **Timeline** — see the 13 tracks and 44 keyframes, their easings, and what every property does over time.
- **Check** — walk through the 33 runtime samples and the warning rules that protect your video.
- **Proof** — view the six-frame proof sheet, its hashes, and the JSON report side by side.
- **MCP** — a guided walkthrough of the twelve Model Context Protocol tools and a captured session.
- **3D Lab** — the “Neural Launch Lab”: a real Three.js network that grows as you answer eight questions, with voice narration.
- **Quiz** — the same eight questions as a fast, keyboard-friendly quiz with instant explanations.

![Studio page from the SceneProof live demo](docs/assets/posters/studio.png)

---

<a id="beginner-guide"></a>

## 🌱 Beginner guide — read this and you are a professional

New to 3D, video pipelines, or AI agents? This section explains everything in plain language. By the end of it you will understand the whole product — and you will be able to explain it to anyone.

### The one-sentence version

**SceneProof is a machine that turns a written recipe for a 3D animation into a video file, and then hands you a receipt that proves the video is right.**

### The words you need

| Word | What it means here |
| --- | --- |
| **Scene** | A single JSON file that describes what is in your animation: the camera, objects, lights, text, and how they move over time. |
| **JSON** | A simple text format for structured data — curly braces, names, and values. If you can edit a playlist or a settings file, you can edit JSON. |
| **Schema** | The rulebook for a scene: which names are allowed, what type of value each one takes, and what the defaults are. SceneProof ships its rulebook as JSON Schema, so editors and agents can read it too. |
| **Validate** | Check the recipe against the rulebook and logical rules before anything is drawn. Fast, and no browser needed. |
| **Check** | Open the scene in a real headless browser, sample it across time, and look for problems a rulebook cannot see — like text hanging off the edge of the frame or an object outside the camera. |
| **Verify** | Compare what the animation is supposed to do — written as a small expectations file — with what the sampled timeline actually does. Every expectation passes or fails with expected versus actual and a trace of the samples behind it. |
| **Render** | Draw the animation. A **still** is one PNG image at a chosen moment. A **video** is every frame drawn in order and encoded as an MP4. |
| **Headless browser** | A real Chromium browser with no window. It runs the same Three.js WebGL2 code a normal browser runs, with software rendering, so it works on servers and laptops without a GPU. |
| **FFmpeg** | The standard free tool that turns a sequence of PNG frames into an H.264 MP4 video file. |
| **Proof sheet** | One PNG image showing six frames from your video, arranged in a 3×2 grid. Glance at it and you can see the whole story. |
| **Hash (SHA-256)** | A short fingerprint of a file. If one pixel or byte changes, the fingerprint changes. Hashes let you compare renders and detect silent regressions. |
| **Report** | A JSON file written next to every video. It records what was rendered, with which versions of everything, plus the hashes. |
| **Manifest** | A JSON inventory of output files with their sizes and SHA-256 hashes. `verify-artifact` checks every listed file later and detects edits, missing files, or wrong bytes. |
| **Export preset** | A named output format — for example square, vertical, or widescreen — with its own width, height, fps, safe margins, and protected entities. |
| **Safe area** | The margin inside a frame that important text and subjects should stay out of or inside of, expressed as fractions of the canvas. |
| **Captions** | Timed text cues displayed over video, with readability limits such as characters per line and characters per second. They can be exported as SRT or VTT subtitle files. |
| **JSON Patch** | A standard list of small edit operations (add, remove, replace, move, copy, test) applied to a JSON document. SceneProof validates each step and rolls back the whole edit if any step fails. |
| **CLI** | Command line interface — you type a command like `sceneproof render scene.json -o out.mp4` in a terminal. |
| **MCP** | Model Context Protocol — a standard way for an AI assistant to call tools. SceneProof’s MCP server exposes validation, checking, verification, export, captions, patch/fix, rendering, and manifest verification as tools an agent can use directly. |
| **Deterministic** | The same inputs produce the same output. SceneProof removes the usual sources of randomness (wall clock, unseeded particles, network requests) so repeated renders on the same machine match. |

### How it works, as a story

Imagine you ask an AI assistant: *“Make me an 8-second launch video for a chrome speaker called AURA One.”*

1. **The assistant writes a scene.** It writes a JSON recipe: a camera, a speaker built from cylinders, rings and spheres, a studio light, four text overlays, and tracks that move and fade things over eight seconds.
2. **SceneProof validates it.** It checks spelling of every field, that every object references a real material, that ids are unique, that keyframes are in order, and that model paths stay inside your folder. If something is wrong, you get a message with a JSON Pointer to the exact field and a hint for fixing it.
3. **SceneProof checks it.** It opens the scene in a headless Chromium browser and samples it four times per second (33 samples for an 8-second scene). It looks for overlays and captions leaving the canvas, entering safe margins, clipping, or failing contrast; overlapping overlays; visible 3D objects outside the camera; and protected entities leaving a custom safe area.
4. **SceneProof verifies it against the brief.** You (or the assistant) write a few expectations — the headline shows up before the subtitle, the product rises while staying in frame, the footer hides early. SceneProof samples the timeline at the same moments plus each window boundary and reports every expectation with expected, actual, and a trace.
5. **SceneProof exports and renders it.** It draws each of the 240 frames at 1280×720 into PNG images, encodes them with FFmpeg into an H.264 MP4, and builds a six-frame proof sheet. It can also render several export presets — square, vertical, or custom — with their own safe areas and captions, burn captions into video, and write SRT/VTT subtitle files.
6. **SceneProof proves it.** It writes a report with the video’s hash, the proof sheet’s hash, the versions of Node, Chromium, Three.js, WebGL, and FFmpeg, and the check results, plus an artifact manifest whose listed files can be rechecked at any time.
7. **Repairs are transactional.** When a scene needs edits, JSON Patch or the structured fix loop updates it step by step; if validation fails, every step is rolled back and the last good scene stays untouched.

### What a professional does with it

- **You do not trust a video because it exists.** You trust it because you can see the proof sheet, read the report, rerun the command, and get the same hash.
- **You fix problems before they cost time.** Validation takes milliseconds. A strict check takes a couple of seconds and stops a bad render before any frames are drawn.
- **You keep the scene as data.** No scripts, no hidden code, no plugin that can do surprising things. The scene is a document you can review line by line.
- **You let agents do the boring part.** The MCP server gives an AI assistant the schema, validation, checking, verification, export, captions, patch/fix, rendering, and artifact verification as tools — so it can iterate without guessing.

That is the entire idea. Everything below is detail.

---

## What SceneProof does

```text
scene.json
   │
   ├─ validate ──► schema + semantic rules, JSON Pointer issues, codes, hints, suggested patches
   │
   ├─ check ─────► headless Chromium timeline samples for 11 warning types (layout, contrast, captions, safe areas)
   │
   ├─ verify ────► expectations vs sampled timeline (PASS/FAIL + trace)
   │
   ├─ fix ───────► structured suggestedPatch repairs applied in a validated loop
   │
   ├─ patch ─────► atomic RFC 6902 JSON Patch or update steps, validation + rollback + transcript
   │
   ├─ still ─────► one PNG at any time, any even size from 16 to 4096
   │
   ├─ render ────► PNG frames → H.264 MP4 (yuv420p, faststart)
   │                 + <name>.proof.png (6 frames, 3×2)
   │                 + <name>.report.json (environment, checks, hashes)
   │                 + <name>.manifest.json (verifiable SHA-256 subjects)
   │
   ├─ export ────► every export preset as stills or videos, with safe areas,
   │                 burned-in captions, SRT/VTT files, reports, and manifest
   │
   ├─ captions ──► export SRT/VTT or import SRT/VTT into a scene
   │
   ├─ verify-artifact ► recheck manifest subjects, sizes, and SHA-256 hashes
   │
   ├─ preview ───► interactive local preview in your browser
   │
   ├─ schema ────► JSON Schema draft 2020-12 for editors and agents
   │
   └─ mcp ───────► the same workflow as 12 MCP tools over stdio
```

### User stories

- **As an AI agent**, I call `get_schema`, then `validate_scene`, then `check_scene`, then `verify_scene` against my brief. When validation returns `suggestedPatch` operations I can call `fix_scene` or `patch_scene` with rollback, inspect frames with `render_still`, export presets with `export_scene`, captions with `export_captions`, render with `render_video`, and confirm manifests with `verify_artifact`.
- **As a solo creator**, I keep my scene in one JSON file, run `sceneproof preview scene.json` to see it play, `sceneproof export scene.json --out out --strict` for square, vertical, and widescreen cuts with captions, and `sceneproof render scene.json -o out/launch.mp4 --strict` for the main video.
- **As a reviewer**, I open the proof sheet and the report, run `verify-artifact` on the manifest, and verify caption files and export outputs without re-rendering.
- **As a team running automation**, I use `--strict` so runtime warnings fail the build, apply JSON Patch updates transactionally, and compare hashes in manifests across commits to catch regressions in the same environment.
- **As a learner**, I use the live demo pages — Studio, Timeline, Check, Proof, MCP, the 3D Lab, and the Quiz — to understand the pipeline by touching it.

---

## Features

### Strict scene validation, before anything renders

- Zod schemas use **strict objects**: misspelled or unknown fields are errors, not silently ignored.
- Every material, entity, overlay, and track has documented defaults, so a small scene is valid and a missing optional field behaves predictably.
- Semantic rules go beyond types: unique ids, reserved names, parent references (and parent cycles), material references, track targets and property compatibility, keyframe time order and bounds, value types per property, gradient stop order, canvas parity, camera/fog ranges, shadow map size, and more.
- Every issue carries a **stable code** (for example `track.time_order`, `entity.parent_cycle`, `material.missing`, `schema.unknown_property`), a **JSON Pointer path** to the exact field, a plain-language **message**, and usually a **hint** that tells you how to fix it.
- Model assets are restricted to `.glb` and `.gltf` **inside the scene’s directory**, with traversal and symlink-escape protection; missing assets are reported during validation.
- Validation issues that have a safe mechanical repair include `suggestedPatch` operations — for example removing an unknown property, clamping an out-of-range value, or rounding odd dimensions — which `fix` applies in a loop.
- `sceneproof schema --out scene.schema.json` exports the input schema as **JSON Schema draft 2020-12** for editors, code generation, and agents.

### Runtime checks in a real browser

Some problems only exist once the scene is drawn. `check` mounts the scene in pinned headless Chromium with software WebGL2 and samples it across the timeline (default 4 samples per second, configurable from 0.25 to 30). It reports eleven warning types:

| Code | What it catches |
| --- | --- |
| `overlay-offscreen` | A visible text overlay extends outside the canvas. |
| `overlay-safe-area` | A visible text overlay enters the safe margin (default 5%, or a custom `safeArea`). |
| `overlay-clipped` | A visible overlay’s text overflows its box and may be clipped. |
| `overlay-contrast` | A mostly opaque overlay’s text falls below the WCAG contrast minimum on the rendered backdrop (4.5:1 normal, 3:1 large). |
| `overlay-overlap` | Two visible overlays overlap by more than 15% of the smaller one’s area. |
| `caption-offscreen` | An active caption extends outside the canvas. |
| `caption-safe-area` | An active caption enters the safe margin. |
| `caption-clipped` | An active caption’s wrapped text overflows its box. |
| `caption-contrast` | An active caption’s text falls below its contrast minimum on the rendered backdrop. |
| `entity-offscreen` | A visible mesh or model is fully outside the camera frustum. |
| `entity-safe-area` | A visible protected entity listed in the check `safeArea.entityIds` extends outside the safe margin. |

Each warning names the target, the time (or time range), and what to do about it. Overlay and caption layout warnings can also carry a `suggestedPatch`. `--strict` turns any warning into a failure **before** the first video frame is written. The same check pass runs inside every `render` and `export`, and its result is stored in the report. Contrast is measured against rendered pixels, CSS backgrounds, and vignette, so a dark overlay box or solid backdrop can satisfy it while a busy scene may not.

### Brief-driven verification

`check` catches layout accidents; `verify` checks whether the motion matches what you asked for. Write a small expectations file next to your scene:

```json
{
  "version": 1,
  "expectations": [
    { "id": "eyebrow-visible", "type": "visible", "target": "eyebrow", "during": [1.25, 6.25] },
    { "id": "headline-before-subtitle", "type": "appearsBefore", "first": "headline", "then": "subtitle" },
    { "id": "footer-hidden-early", "type": "hidden", "target": "footer", "during": [0, 4.75] },
    { "id": "aura-rises", "type": "moves", "target": "aura", "axis": "y", "minDelta": 0.06, "during": [0, 4] },
    { "id": "body-stays-in-frame", "type": "staysInFrame", "target": "body", "during": [0, 8] }
  ]
}
```

| Type | What must be true |
| --- | --- |
| `visible` | The target is visible at every sampled moment in the window. |
| `hidden` | The target is never visible in the window. |
| `staysInFrame` | The target is inside the frame whenever it is present in the window. |
| `appearsBefore` | `first` becomes visible strictly before `then`. |
| `moves` | The target’s `axis` position changes by at least `minDelta` (signed) between the first and last sample in the window. |

- **Targets** are entity or overlay ids. Groups have no visibility of their own and overlays have no 3D position, so those targets are rejected during validation with a hint.
- **Windows** default to the full scene duration. Each window is `[start, end]` with `0 <= start < end <= duration`; at most 200 expectations are allowed, and ids must be unique.
- **Sampling** uses the same grid as `check` (default 4 samples per second, configurable with `--samples-per-second`) plus every window boundary, so the start and end of a window are measured exactly.
- **Visibility** means opacity above 0.05 and inside the frame. A present entity outside the camera frustum is out of frame; an absent target is hidden.
- **Results** carry `id`, `type`, `ok`, `expected`, `actual`, an actionable `hint` on failures, and a per-sample `trace` (`{t, present, inFrame, visible}`, `{t, value}`, or `{t, first, then}`). Any failed expectation makes the command exit 1; `--trace` also prints traces for passing expectations, and `--json` returns the full structured result.

```bash
node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json
```

```text
Verify passed: 8 expectations across 33 samples (0 failed).
PASS eyebrow-visible [visible] "eyebrow" visible throughout 1.25-6.25s — visible at all 21 samples
PASS headline-before-subtitle [appearsBefore] "headline" appears before "subtitle" — "headline" first visible at 0.75s, "subtitle" at 1.25s
...
```

A failing expectation shows what happened and where, instead of only saying no:

```text
FAIL title-early [visible]
  expected: "headline" visible throughout 0-0.5s
  actual: not visible at 0s, 0.25s, 0.5s
  hint: Keep "headline" on screen for the whole window; check its opacity track and position.
  trace:
    0s hidden
    0.25s hidden
    0.5s hidden
```

Expectation errors use stable codes such as `expectation.target_unknown`, `expectation.target_unsupported`, `expectation.window_order`, `expectation.window_out_of_bounds`, `expectation.id_duplicate`, and `expectation.same_target`, with JSON Pointer paths. The example expectations live in `examples/launch.expect.json`.

### Deterministic rendering

- Chromium runs with fixed flags: ANGLE + SwiftShader software rendering, sRGB color profile, hidden scrollbars, fixed viewport at device scale factor 1.
- The browser context uses UTC, `en-US`, reduced motion, and aborts every non-local network request.
- Particles use a seeded pseudo-random generator; there is no wall-clock or layout-dependent randomness in a scene.
- Every frame is rendered by evaluating the scene at an exact time `i / fps`, not by accumulating deltas.
- The proof sheet, report, manifest, and hashes are written for every video. Two independent still renders at the same size and time produce identical PNG bytes in the pinned environment (verified: SHA-256 `f5cb8013…`).

Byte-identical output across different operating systems, GPU drivers, browser builds, or FFmpeg builds is **not** promised. The report records the environment so comparisons are honest.

### Stills and H.264 video with proof

- **Stills:** one PNG at any time `t`, any even width/height between 16 and 4096. Output directories are created automatically.
- **Video:** every frame is rendered to PNG, then encoded with system FFmpeg using `libx264`, `-preset medium`, `-crf 18`, `yuv420p`, `+faststart`, no audio.
- **Proof sheet:** always six frames sampled evenly across the timeline (frames 0, 48, 96, 143, 191, 239 for a 240-frame video), each scaled to 640 px wide and arranged 3×2 in one PNG.
- **Report:** a JSON file beside the video with scene summary, runtime environment (Node, Playwright, Chromium, Three.js, WebGL renderer/vendor, FFmpeg), check results, output metadata, and SHA-256 hashes of both the video and the proof sheet.
- **Manifest:** a verifiable inventory tying the scene document, assets, build environment, check results, video, proof sheet, and report together with relative paths and SHA-256 hashes; `verify-artifact` rechecks it later.
- **`--keep-frames`** keeps the intermediate PNG sequence next to the video.

### Export presets, safe areas, and captions

Add `exports` and `captions` to a scene when one document needs several deliverables:

```json
{
  "captions": [
    {
      "id": "tagline",
      "start": 0.5,
      "end": 2.8,
      "text": "Sound in full dimension.",
      "position": "bottom",
      "style": "boxed",
      "background": "#0b1020"
    }
  ],
  "exports": [
    {
      "id": "square",
      "width": 1080,
      "height": 1080,
      "safeArea": { "top": 0.08, "right": 0.08, "bottom": 0.08, "left": 0.08, "entityIds": ["aura"] }
    },
    {
      "id": "vertical",
      "width": 1080,
      "height": 1920,
      "fps": 30
    }
  ]
}
```

- **Export presets:** up to 12 unique IDs per scene. Each has even `width`/`height` from 16 to 4096, optional `fps` from 1 to 120 (default scene fps), and a `safeArea` with `top`, `right`, `bottom`, and `left` insets from 0 to 0.45 (default 0.05 each). Opposite margins must sum below 0.9. `safeArea.entityIds` lists up to 500 existing mesh/model IDs whose bounds must stay inside the margins; groups are rejected because they have no visible bounds.
- **Captions:** up to 500 timed cues. Each cue has `id`, `start`, `end`, `text` (up to 500 chars), optional `language` and `words`, `position` (`bottom`, `top`, `center`), `style` (`minimal`, `bold-pop`, `boxed`, `karaoke`), `color` (default `#ffffff`), optional `background`, `maxCharsPerLine` (10–120, default 42), `maxLines` (1–4, default 2), `maxCps` (1–60, default 17), `minDuration` (0–60, default 1.2), and `fontSize` (12–160, default 44). Cues cannot overlap, exceed the scene duration, wrap past `maxLines`/`maxCharsPerLine`, or read faster than `maxCps`. Optional `words` must join to the cue text, stay inside the cue window, and be ordered and non-overlapping. `karaoke` highlights the active word.
- **Export behavior:** `export <scene.json> --out <dir>` requires at least one export preset and defaults to `--mode stills`, rendering each preset at `--time` (default midpoint) to `<id>.png`, writing `<id>.report.json`, checking with that preset’s safe area, and writing `captions.srt`/`captions.vtt` when captions exist. `--mode videos` renders every preset through the full timeline to `<id>.mp4` plus proof, report, and per-video manifest; `--time` is rejected in video mode. Every export writes `export.manifest.json` listing each preset result, caption file, and nested video manifest. `--strict` aborts on any runtime warning.
- **Caption import/export:** `captions <scene.json> -o captions.srt|vtt` writes standard SubRip/WebVTT from the scene. `captions <scene.json> --from captions.srt|vtt -o scene.json` parses cues, assigns `cue-1…` IDs and caption defaults, validates the resulting scene, and writes the updated scene atomically.
- `export.manifest.json` and per-video manifests follow the `sceneproof.manifest` version 1 shape: tool version, generation time, scene/build-definition summary and asset hashes, builder environment, aggregate check results, and a `subjects` list with relative file path, kind, byte size, media type, SHA-256, and optional metadata. The same caption and safe-area rules apply in CLI, MCP, and TypeScript API calls.

### Verifiable artifact manifests

`render` writes `<name>.manifest.json` beside the video and `export` writes `export.manifest.json` for the whole export. Check any manifest later with:

```bash
node dist/cli.js verify-artifact out/launch.manifest.json
node dist/cli.js verify-artifact out/export.manifest.json --json
```

The verifier validates manifest structure, rejects path escapes, checks that every listed subject exists as a regular file inside the manifest directory, and compares its byte count and SHA-256 with the recorded values. Tampering, truncation, wrong bytes, missing files, and unsafe paths produce stable issue codes and exit code 1. The MCP `verify_artifact` tool and `verifyArtifactManifest` API perform the same checks.

### Transactional JSON Patch and structured fixes

`patch` accepts a standard RFC 6902 JSON Patch array (add, remove, replace, move, copy, test; 1–1000 operations) or a list of up to 100 labeled update steps:

```json
[
  { "label": "retitle", "patch": [{ "op": "replace", "path": "/meta/title", "value": "AURA One — Launch edit" }] },
  { "label": "tighten-safe-area", "patch": [{ "op": "replace", "path": "/exports/0/safeArea/bottom", "value": 0.1 }] }
]
```

```bash
node dist/cli.js patch examples/launch.json --patch edit.json -o edited.json --json
node dist/cli.js patch examples/launch.json --patch edit.json --strict --dry-run
```

The input scene must validate first. Each step is applied to a copy, then the whole scene (and optional expectations) is statically validated; `--strict` also runs the browser check after each step. If a patch operation or validation check fails, the transaction stops, rolls back to the original scene, writes no output, and returns `rolledBack: true`, the failed step index, issues, before/after SHA-256 hashes, and a hashed transcript. On success it writes atomically to `--output` (or updates the input file in place when `--output` is omitted; `--dry-run` writes nothing). Output is never partially written.

`fix` is the automatic repair loop:

```bash
node dist/cli.js fix broken.json --max-rounds 50 -o fixed.json --json
```

It validates the scene (and optional expectations via `--expect`), takes issues that carry a `suggestedPatch`, applies them one at a time, and repeats until no fixable issue remains or a cycle/step limit is hit. Typical fixes include removing unknown properties, clamping numeric bounds, and rounding odd canvas or export dimensions to even. It reports each applied fix, remaining issues, changed flags, and before/after hashes, and only writes `--output` when `ok` and the scene changed. Both `patch` and `fix` are available over MCP (`patch_scene`, `fix_scene`) and in the TypeScript API.

### Rich declarative scene language

- **Canvas & timing:** width/height from 16 to 4096 (default 1920×1080), fps from 1 to 120 (default 30), duration up to 600 seconds, capped at 36,000 frames.
- **Camera:** field of view 1–120° (default 35), position, target, near, far.
- **Backgrounds:** solid, linear gradient, or radial gradient (circle or ellipse) with 2–8 stops.
- **Lighting:** studio environment map or none, plus up to 16 lights: ambient, hemisphere, directional, point, and spot — with intensity, color, distance, decay, angle, and shadow settings (128–4096 px shadow maps, bias, normal bias, radius).
- **Look:** exposure, vignette, environment intensity; optional fog with color, near, far.
- **Materials:** physically based materials with color, metalness, roughness, emissive color and intensity, clearcoat and clearcoat roughness, sheen color/roughness, transmission, thickness, IOR, opacity, transparency, depth write, side, flat shading, wireframe, and environment map intensity.
- **Entities (up to 500):** groups with parenting; meshes using nine geometry types (sphere, box, cylinder, torus, plane, circle, cone, ring, capsule); models from `.glb`/`.gltf`; seeded particle fields up to 5,000 particles. Every entity supports transforms, visibility, opacity, shadows, and parent groups.
- **Text overlays (up to 100):** plain text with x/y (normalized), origin, alignment, font size (4–512), weight, letter spacing, line height, color, opacity, scale, blur, max width, text transform, italic, optional rounded background with border, and optional drop shadow. Text is rendered with the bundled Inter variable font.
- **Animation tracks (up to 1,000 tracks, 2,000 keys each):** animate `position`, `rotation`, `scale`, `opacity`, `target`, `fov`, `x`, `y`, and `blur`, with 19 easing curves from linear through quad/cubic/quart/expo/sine/back. Overlay content is set with `textContent` — overlay text is never interpreted as HTML.
- **Exports and captions:** up to 12 export presets with per-format size/fps/safe areas and protected entities, plus up to 500 timed captions with wrapping, CPS/line/duration limits, karaoke word highlights, burned-in video rendering, and SRT/VTT import/export.

### Local interactive preview

`sceneproof preview scene.json` serves an interactive browser preview at a loopback-only URL printed in the terminal, with play/pause, timeline scrubbing, scene metadata, and runtime check results. It uses the same runtime and assets as rendering, so what you see is what you render.

### CLI, MCP, TypeScript API, and schema export

The same workflow is available four ways: the `sceneproof` CLI, a stdio MCP server with twelve tools, an importable TypeScript API (validation, verification, still/video/export rendering, captions, patching, fixes, manifests, and preview server), and JSON Schema export. All outputs and MCP paths are confined safely: the render server binds to `127.0.0.1` on an ephemeral port, MCP output stays inside its working directory, symlinks are checked, and the browser cannot reach the network.

### Live demo pages included in this repository

The `docs/` folder is a complete static site, deployed with GitHub Pages:

- `preview.html` — the landing page, with a live Three.js hero and a tabbed demo board that lazy-loads the real app pages in an iframe (only the active page runs).
- `app/studio.html`, `app/timeline.html`, `app/check.html`, `app/proof.html`, `app/mcp.html` — interactive walkthroughs of each step, driven by the real scene data in `docs/assets/`.
- `app/neural-lab.html` — a real Three.js 3D learning game with optional voice narration.
- `app/quiz.html` — an eight-question quiz with keyboard controls and explanations.

---

## Requirements and install

- **Node.js 22.18 or newer.**
- **FFmpeg** with `libx264` on your `PATH`.
- **Chromium** installed for Playwright:

```bash
npm install
npx playwright install chromium
npm run build
node dist/cli.js --version
```

On a fresh Linux machine, you may also need the system libraries installed by:

```bash
npx playwright install --with-deps chromium
```

The tested baseline is **Linux x64**, Chromium 1259 (Chrome 160.0.8195.19), SwiftShader software WebGL 2, Node v24.15.0, and FFmpeg 8.0.1. Other platforms work, but byte-identical output is only expected when the browser, driver, fonts, and FFmpeg build are pinned.

The package is not published to npm yet. Install from source and optionally link the binary:

```bash
npm link
sceneproof --version
```

---

## Quick start

```bash
node dist/cli.js validate examples/launch.json
node dist/cli.js check examples/launch.json --strict
node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json
node dist/cli.js still examples/launch.json --time 3 -o out/aura.png
node dist/cli.js render examples/launch.json -o out/aura.mp4 --strict
node dist/cli.js verify-artifact out/aura.manifest.json
node dist/cli.js preview examples/launch.json
```

A successful render writes four files:

- `out/aura.mp4` — H.264, `yuv420p`, `+faststart`, no audio.
- `out/aura.proof.png` — six frames sampled across the timeline, 3×2 grid.
- `out/aura.report.json` — scene summary, runtime environment, checks, hashes, and output metadata.
- `out/aura.manifest.json` — verifiable SHA-256 inventory of the manifest subjects.

Use `--keep-frames` to keep the rendered PNG sequence in `out/aura.frames/`.

To render export presets (a scene needs at least one `exports` entry) or edit a scene safely:

```bash
node dist/cli.js export my-scene.json --out out/formats --strict
node dist/cli.js export my-scene.json --out out/formats --mode videos --strict
node dist/cli.js captions my-scene.json -o out/captions.srt
node dist/cli.js captions my-scene.json --from transcript.vtt -o my-scene-with-captions.json
node dist/cli.js patch my-scene.json --patch edit.json -o my-scene-edited.json --json
node dist/cli.js fix broken-scene.json --max-rounds 50 -o fixed.json --json
```

The example scene, `examples/launch.json`, is a 1280×720, 30 fps, 8-second product launch for “AURA One” with 18 entities, 10 materials, 4 overlays, 13 tracks, 44 keyframes, and 33 runtime check samples. The export and caption features are optional scene fields; see [Export presets, safe areas, and captions](#export-presets-safe-areas-and-captions).

---

<a id="agent-quick-reference"></a>

## Agent quick reference

For coding agents, [`docs/llms.txt`](docs/llms.txt) is a compact, task-oriented guide to the schema, commands, MCP tools, validation loop, safe editing rules, and proof artifacts. Start with `get_schema` or `sceneproof schema --out scene.schema.json`, validate every candidate before rendering, and prefer `patch_scene`/`fix_scene` over partial rewrites so a failed edit cannot leave a broken scene on disk.

![AURA One still rendered by SceneProof](docs/aura-still.png)

![Six-frame proof sheet from the AURA One example](docs/aura-proof.png)

---

## CLI reference

```text
sceneproof validate <scene.json> [--json]
sceneproof check <scene.json> [--json] [--strict] [--samples-per-second N] [--width N --height N]
sceneproof verify <scene.json> --expect <expectations.json> [--json] [--trace] [--samples-per-second N] [--width N --height N]
sceneproof still <scene.json> --output <image.png> [--time S] [--width N --height N] [--json]
sceneproof render <scene.json> --output <video.mp4> [--strict] [--keep-frames] [--samples-per-second N] [--width N --height N] [--json]
sceneproof export <scene.json> --out <dir> [--mode stills|videos] [--time S] [--strict] [--samples-per-second N] [--json]
sceneproof patch <scene.json> --patch <file.json> [--output <scene.json>] [--dry-run] [--strict] [--samples-per-second N] [--json]
sceneproof fix <scene.json> [--expect <file>] [--output <scene.json>] [--max-rounds N] [--dry-run] [--json]
sceneproof captions <scene.json> --output <caption.srt|caption.vtt|scene.json> [--from <caption.srt|caption.vtt>] [--json]
sceneproof verify-artifact <manifest.json> [--json]
sceneproof preview <scene.json> [--port N] [--json]
sceneproof schema [--out <file.json>]
sceneproof mcp
sceneproof --help | --version
```

| Command | What it does |
| --- | --- |
| `validate` | Checks JSON syntax, the strict schema, references, parenting, materials, tracks, captions, exports, and model assets. No browser required. Issues can include `suggestedPatch`. |
| `check` | Validates, then mounts in headless Chromium and samples the timeline for the 11 layout, contrast, caption, safe-area, and visibility warnings. `--strict` makes warnings fail. |
| `verify` | Validates the scene and `--expect <expectations.json>`, samples the timeline, and evaluates visible, hidden, staysInFrame, appearsBefore, and moves expectations with expected versus actual and traces. Exits 1 if any expectation fails. |
| `still` | Validates and renders one PNG frame at `--time` (default 0). |
| `render` | Validates, checks, renders every frame, encodes the MP4, and writes the proof sheet, report, and artifact manifest. |
| `export` | Validates and renders every export preset to `--out` as stills (default at midpoint or `--time`) or full videos, with per-preset safe areas, reports, SRT/VTT captions when present, and `export.manifest.json`. |
| `patch` | Starts from a valid scene and applies an RFC 6902 patch or labeled update steps atomically, validating after each step (and running runtime checks with `--strict`). Rolls back on failure and writes only on success; without `--output` a successful patch updates the input file in place. |
| `fix` | Repeatedly applies structured `suggestedPatch` repairs from validation (and optional expectations) until none remain, a cycle is detected, or `--max-rounds` is reached. Writes output only when valid and changed. |
| `captions` | Exports scene captions to SRT/VTT, or imports SRT/VTT with `--from` into a validated scene JSON file. |
| `verify-artifact` | Rechecks a manifest and every subject file’s relative path, existence, byte size, and SHA-256; exits 1 with stable issue codes on tamper, missing files, or path escapes. |
| `preview` | Serves an interactive browser preview on `127.0.0.1` at `--port` (0 picks a free port). |
| `schema` | Prints the scene JSON Schema (draft 2020-12, input form) or writes it with `--out`. |
| `mcp` | Runs the Model Context Protocol server over stdio with twelve tools. |

**Options:** `-o, --output <path>`, `--out <dir|file>`, `-t, --time <seconds>`, `--expect <file>`, `--width N --height N` (even integers 16–4096, supplied together), `--samples-per-second N` (0.25–30, default 4), `--strict`, `--trace`, `--keep-frames`, `--mode stills|videos`, `--patch <file>`, `--from <subtitle file>`, `--max-rounds N`, `--dry-run`, `--port N`, `--json`, `-h, --help`, `-v, --version`.

Exit codes: `0` on success, `1` when validation, strict checks, artifact verification, or rendering fail, `2` for usage errors. `--json` prints machine-readable output on stdout for scripts and agents. The CLI never accepts arbitrary code or scripts; patch files are validated JSON Patch operations only.

---

## The scene language

Here is a complete, valid scene you can save as `example.json` and render:

```json
{
  "version": 1,
  "canvas": { "width": 1280, "height": 720 },
  "fps": 30,
  "duration": 4,
  "background": {
    "type": "radial",
    "stops": [
      { "color": "#0b1020", "at": 0 },
      { "color": "#16243f", "at": 1 }
    ]
  },
  "materials": {
    "chrome": { "color": "#d8e6ff", "metalness": 0.9, "roughness": 0.18 }
  },
  "entities": [
    {
      "type": "mesh",
      "id": "orb",
      "geometry": { "type": "sphere", "radius": 1 },
      "material": "chrome"
    },
    {
      "type": "particles",
      "id": "dust",
      "count": 120,
      "area": [6, 3, 3],
      "size": 0.03,
      "color": "#8fd7ff",
      "opacity": 0.5
    }
  ],
  "overlays": [
    {
      "id": "title",
      "text": "AURA One",
      "x": 0.5,
      "y": 0.82,
      "fontSize": 56,
      "color": "#ffffff"
    }
  ],
  "tracks": [
    {
      "target": "orb",
      "property": "rotation",
      "keys": [
        { "t": 0, "value": [0, 0, 0] },
        { "t": 4, "value": [0, 360, 0] }
      ]
    },
    {
      "target": "title",
      "property": "opacity",
      "keys": [
        { "t": 0, "value": 0 },
        { "t": 0.8, "value": 1, "ease": "easeOutCubic" }
      ]
    }
  ]
}
```

Conventions:

- Scene coordinates are world units; camera and entity rotations are in degrees; times are in seconds.
- Overlay `x` and `y` are normalized to the canvas (0–1); font sizes and padding are design pixels scaled from a 1080-pixel-tall canvas.
- Every field has a default unless it is required (`duration`, for example). Unknown fields are rejected.
- The full schema is available as JSON Schema draft 2020-12:

```bash
node dist/cli.js schema --out scene.schema.json
```

A pre-generated copy lives at [docs/assets/scene.schema.json](docs/assets/scene.schema.json), and the full AURA One example is at [examples/launch.json](examples/launch.json).

---

## MCP server

Start the stdio server:

```bash
node dist/cli.js mcp
```

Example client configuration:

```json
{
  "mcpServers": {
    "sceneproof": {
      "command": "node",
      "args": ["/absolute/path/to/sceneproof/dist/cli.js", "mcp"]
    }
  }
}
```

| Tool | Access | What it does |
| --- | --- | --- |
| `get_schema` | read-only | Returns the JSON Schema (draft 2020-12) for scenes. |
| `validate_scene` | read-only | Strict validation with JSON Pointer issue paths, stable codes, hints, and `suggestedPatch`. Optional `assetDir` checks model files. |
| `check_scene` | read-only | Validates, mounts in headless Chromium, samples the timeline, and reports the 11 overlay, caption, contrast, safe-area, and entity warnings. Accepts `strict`, `samplesPerSecond`, optional output dimensions, and custom `safeArea`. |
| `verify_scene` | read-only | Validates the scene and an expectations object, samples the timeline, and evaluates visible, hidden, staysInFrame, appearsBefore, and moves expectations. Returns expected vs actual, hints, and traces; `ok=false` when any expectation fails. |
| `render_still` | writes | Validates, renders one PNG at `time`, writes it inside the server working directory, and returns metadata plus the PNG image content. |
| `render_video` | writes | Validates, checks, renders every frame, encodes MP4 with FFmpeg, and writes the proof sheet, report, and artifact manifest beside the output. |
| `patch_scene` | writes | Applies RFC 6902 JSON Patch operations (`patch`) or labeled update steps (`steps`) transactionally, validating each step (`strict` also checks in the browser), rolling back on failure, and optionally writing the result. |
| `fix_scene` | writes | Repeatedly applies structured `suggestedPatch` repairs to the scene (and optional expectations), reports applied fixes and remaining issues, and optionally writes the fixed scene. |
| `export_scene` | writes | Renders every export preset as stills or videos with per-preset safe areas, reports, captions SRT/VTT when present, and a verifiable `export.manifest.json`; `strict` aborts on warnings. |
| `export_captions` | writes | Writes scene captions as SRT or VTT to a path inside the working directory. |
| `import_captions` | read-only | Parses raw SRT/VTT text into scene caption objects with generated IDs and defaults, returning the caption array and format. |
| `verify_artifact` | read-only | Rechecks a manifest file and every subject’s relative path, existence, byte size, and SHA-256. |

Notes:

- All output paths, output directories, manifests, and `assetDir` are resolved inside the server’s working directory with symlink checks; paths outside are rejected.
- A scene with model entities must pass `assetDir`; it is relative to the server working directory. Scenes are passed as JSON objects, not file paths.
- A captured demo session is available at [docs/assets/mcp.session.json](docs/assets/mcp.session.json) with its rendered still at [docs/assets/mcp-still.png](docs/assets/mcp-still.png) (a 960×540 frame at t = 3.2 s). The capture lists all twelve tools and nine representative calls.
- Six read-only tools (`get_schema`, `validate_scene`, `check_scene`, `verify_scene`, `import_captions`, `verify_artifact`) are annotated read-only and idempotent; six write tools (`render_still`, `render_video`, `patch_scene`, `fix_scene`, `export_scene`, `export_captions`) are annotated as writing files, so clients can ask for confirmation appropriately. Structured tool failures return `ok: false` in normal JSON results with actionable issue details.

---

## TypeScript API

```ts
import { validateScene, renderStill } from "sceneproof";

const loaded = validateScene(sceneInput);
if (!loaded.ok || !loaded.scene) {
  console.error(loaded.issues);
  process.exit(1);
}

await renderStill(loaded.scene, undefined, {
  output: "out/frame.png",
  time: 1.5,
  width: 1280,
  height: 720,
});
```

`renderStill`, `renderVideo`, `checkScene`, `verifyScene`, and `exportScene` require the built browser bundle at `dist/browser/runtime.js`. Run `npm run build` first when working from source. The package exports the schema and JSON Schema generator; validation; verification (`validateExpectations`, `evaluateExpectations`, `loadExpectationsFile`, `verifyScene`); rendering and export (`checkScene`, `renderStill`, `renderVideo`, `exportScene`); captions (`parseCaptionFile`, `cuesToCaptions`, `toSrt`, `toVtt`, `captionCps`, `wrapCaptionText`); patching and transactions (`applyJsonPatch`, `applyUpdateTransaction`, `hashJson`); fix loops (`fixDocuments`); contrast helpers; artifact manifests (`verifyArtifactManifest`, `hashFileSha256`, `artifactSubject`); and the preview server starter.

---

## Architecture

```text
┌────────────────────────────┐
│ scene.json (data only)     │
└─────────────┬──────────────┘
              │
      ┌───────▼────────┐        ┌──────────────────────────┐
      │ src/schema.ts  │        │ src/validate.ts          │
      │ Zod + JSON     │───────►│ JSON Pointer issues,     │
      │ Schema export  │        │ codes, hints, semantics  │
      └───────┬────────┘        └────────────┬─────────────┘
              │                              │
              │                    ┌─────────▼─────────┐
              │                    │ src/server.ts     │ loopback HTTP,
              │                    │ CSP, asset routes │ path confinement
              │                    └─────────┬─────────┘
              │                              │
              │                    ┌─────────▼─────────────────────┐
              │                    │ headless Chromium (Playwright)│
              │                    │ src/browser/runtime.ts        │
              │                    │ Three.js WebGL2 / SwiftShader │
              │                    └─────────┬─────────────────────┘
              │                              │ PNG frames / checks
              │                    ┌─────────▼─────────┐
              │                    │ src/renderer.ts   │ FFmpeg H.264,
              │                    │ proof + report    │ SHA-256 hashes
              │                    └─────────┬─────────┘
              │                              │
      ┌───────▼───────┐            ┌─────────▼────────────┐
      │ CLI  src/cli  │            │ MP4 + proof.png +    │
      │ MCP  src/mcp  │            │ report.json +        │
      └───────────────┘            │ manifest.json        │
                                   └──────────────────────┘
```

| File | Responsibility |
| --- | --- |
| `src/schema.ts` | Strict Zod scene schema, defaults, JSON Schema export, 19 easings. |
| `src/validate.ts` | Static validation: schema issues with codes/paths/hints, parenting, materials, tracks, model paths, file loading helpers. |
| `src/browser/runtime.ts` | Three.js scene assembly, PBR materials, lights, shadows, particles, GLB/GLTF loading, overlays, deterministic timeline evaluation, runtime checks, and the timeline probe used by verification. |
| `src/server.ts` | Loopback HTTP server with CSP, runtime/font/scene routes, sanitized model assets, traversal and symlink defenses. |
| `src/renderer.ts` | Playwright session management, checks, verification sampling, still/video rendering, FFmpeg encoding, proof sheet, report, hashes. |
| `src/verify.ts` | Expectation schemas, semantic validation, file loading, pure evaluation with expected/actual/hint/trace, sample-time merging. |
| `src/probe.ts` | Shared runtime probe types for overlays, captions, and entities. |
| `src/patch.ts` | RFC 6902 JSON Patch engine, JSON Pointer parsing/escaping, canonical JSON hashing. |
| `src/transaction.ts` | Atomic update-step transactions, per-step validation/runtime hooks, rollback transcript, safe atomic file writes. |
| `src/fix.ts` | Structured `suggestedPatch` repair loop with cycle detection and step limits for scenes and expectations. |
| `src/captions.ts` | Caption wrapping, CPS calculation, active cue/word lookup, SRT/VTT encoding and parsing. |
| `src/contrast.ts` | CSS color parsing, alpha compositing, relative luminance, WCAG contrast thresholds. |
| `src/artifact.ts` | Scene asset hashing, artifact subjects/manifests, and symlink-safe manifest verification. |
| `src/preview.ts` | Interactive local preview page: play/pause, scrub, metadata, check results. |
| `src/cli.ts` | The `sceneproof` command. |
| `src/mcp.ts` | MCP stdio server with twelve tools and path confinement. |
| `scripts/build.mjs` | Builds TypeScript declarations/CLI and bundles the browser runtime with esbuild. |
| `docs/` | Static live demo and interactive pages, deployed to GitHub Pages from `main` → `/docs`. |
| `test/` | Vitest suite: 10 files and 74 tests covering interpolation, validation, verification, contrast, captions, patching/transactions, artifacts, server/security, headless renders, and MCP. |

Design choices worth knowing:

- **Data, not code.** A scene is JSON. No custom shaders, scripts, HTML overlays, or plugins.
- **One runtime.** Preview, stills, checks, and video all use the same Three.js runtime and pinned Chromium, so they agree.
- **Proof is part of the product.** Hashes, environment, proof sheet, and report are written automatically by `render`, not bolted on later.
- **Small surface.** A few thousand lines of TypeScript, five runtime dependencies, no native modules.

---

## Verification and evidence

All results below were produced on 2026-12-16 on Linux x64 (Node v24.15.0, Chromium 160.0.8195.19, SwiftShader WebGL 2, FFmpeg 8.0.1). Full details and reproduction steps are in [REPORT.md](REPORT.md).

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 10 test files, 74 tests passed |
| `npm run build` | Passed; `dist/browser/runtime.js` 1,105.5 KB (1,132,030 bytes) |
| `npm pack` | 67 files, 384.0 KB tarball, 1,729.7 KB unpacked |
| Strict 1280×720 render | 8 s, 30 fps, 240 frames, exit 0 in 37.8 s; identical video and proof hashes on re-run |
| FFprobe | H.264, 1280×720, `yuv420p`, 30/1 fps, 240 frames, 8.0 s |
| Video SHA-256 | `a73cc8dc23bbf090cb5ebf4b5b6dd3a340aaa740f9c9755b72858a82b39b4cd7` (546,556 bytes) |
| Proof sheet SHA-256 | `cabc827cc6c1329c90a4f1e95dd10963f7d9980ba710b8627d3e7f816c50eba8` (404,786 bytes) |
| Runtime check | 33 samples, 0 warnings, strict mode enabled |
| Verify example | 8 expectations passed across 33 samples |
| Deterministic stills | Two separate 1280×720 stills at t = 3 were byte-identical (`f5cb8013…`, 387,610 bytes each) |
| Packaged install | Final clean tarball install validated with 0 issues and rendered a 64×64 still matching the direct-run hash; bundled font and runtime resolved |
| MCP stdio session | Listed all twelve tools; schema 59,646 bytes; captured session recorded 9 calls including validate, check, verify, patch, fix, export captions/scene, verify-artifact, and a 960×540 still; `verify_scene` passed 8 of 8 expectations across 33 samples |
| Artifact manifest | Final video manifest verified 3 subjects; appending one byte to the MP4 produced exit 1 with `artifact.subject_size_mismatch` |
| Export, captions, patch, fix smoke | Stills and video presets rendered with safe areas and manifests; SRT/VTT round-trip passed; successful patch and failing patch rollback passed; structured fix removed unknown property and odd dimensions |

Reproduce the core loop:

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build

node dist/cli.js validate examples/launch.json
node dist/cli.js check examples/launch.json --strict
node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json

node dist/cli.js still examples/launch.json \
  -o /tmp/sceneproof/still-a.png --time 3 --width 1280 --height 720

node dist/cli.js render examples/launch.json \
  -o /tmp/sceneproof/launch.mp4 --strict --json

ffprobe -v error -select_streams v:0 \
  -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames \
  -show_entries format=duration,size -of json /tmp/sceneproof/launch.mp4
```

### Security model

- Scene JSON is data, not code; there are no custom shaders, scripts, or HTML.
- The render server binds to `127.0.0.1` on an ephemeral port and applies a Content-Security-Policy.
- The browser context aborts every non-local network request.
- Model assets are restricted to `.glb`/`.gltf` under the scene directory; traversal and symlink escapes are rejected.
- MCP output and asset directories are confined to the server working directory.
- Overlay text is inserted with `textContent`.
- `--strict` stops a bad render before any frames are written.

---

## Comparison

SceneProof is intentionally narrow. The table below is a plain-language positioning snapshot, not a benchmark of engineering quality.

| | **SceneProof 0.1.0** | **Motion SDK 0.3.1** | **Remotion** | **Rive** |
| --- | --- | --- | --- | --- |
| What it is | Local-first proof-oriented 3D motion renderer | Broad Rust/wgpu 3D engine and agent toolkit | React-based video framework | Interactive motion design tool |
| Scene input | Strict JSON document | JSON spec + typed TypeScript SDK, streaming patches | React/TypeScript components | Editor/C++ runtime |
| Rendering | TypeScript + Three.js WebGL2 in headless Chromium | Rust/wgpu: WebGPU with WebGL2 fallback, browser/native/headless | Headless Chromium | Runtime player |
| Native toolchain | None (Node + Chromium + FFmpeg) | Rust for source builds; large bundled engine | None (browser + FFmpeg) | Design tool + runtime |
| Verification | Strict validation with suggested patches, 11 types of runtime checks, brief-driven verify with expected/actual and trace, proof sheet, report, verifiable artifact manifest and SHA-256 hashes | Validation with suggested patches, predicate-based `verify` with trace, determinism and golden images | React testing ecosystem; render pipeline | Interactive preview |
| Export | PNG still, H.264 MP4, square/vertical/custom export presets with safe areas and protected entities, burned-in captions, SRT/VTT, transactional JSON Patch/fix loop | MP4/GIF/PNG sequences, social presets, safe areas, captions, motion blur, seamless-loop checks | Video/audio compositions | Interactive/interactive video formats |
| 3D scope | 8 primitives, PBR materials, lights/shadows, fog, particles, GLB/GLTF text overlays | Large engine surface: physics, splats, terrain, water, modelling kit, characters, film tools | Whatever React/Three.js code you write | 2D/vector interactive animation |
| Install footprint | 384.0 KB packed tarball; five runtime dependencies | Large engine packages (core ~28.8 MB unpacked at the time observed) | npm packages + browser | App + runtime |
| License | MIT | MIT OR Apache-2.0 | Free for small teams; paid tiers for larger use | Free tier; paid tiers |
| Best for | Agent-authored single 3D product/launch videos that must be inspected and proven | Teams that need a full 3D engine with many features and agent tooling | React teams making data-driven or code-driven videos | Designers making interactive animations |

**Choose SceneProof when** you want a strict, small, inspectable loop: one JSON scene in, validated still/video and multi-format exports with proof sheet, report, manifests, and captions out, with no native build and no cloud dependency. **Choose a broader engine when** you need physics, Gaussian splats, terrain, water, modelling tools, rich materials, audio, or a full editing timeline. SceneProof does not pretend to match those engines feature for feature; it competes on trust, simplicity, and a proof-first workflow. See [REPORT.md](REPORT.md#6-comparison-with-motion-sdk) for the detailed comparison.

---

## Limitations and non-goals

- No audio, transitions, editing timeline, or multi-scene compositing.
- No arbitrary JavaScript, custom shaders, physics, or plugin system.
- Overlays and captions are text-only; arbitrary HTML/CSS and per-character styling are intentionally unsupported. Captions are single-language timed cues, one active cue at a time, with no translation workflow or automatic speech recognition.
- Export presets are bounded to 12 per scene and share the scene timeline and deterministic rendering; there is no interactive per-preset re-layout.
- Declarative materials do not expose texture-map fields; GLB/GLTF models can carry their own textures.
- Software WebGL is slower than a GPU; long 1080p scenes and multi-preset video exports take time.
- System FFmpeg is required, and H.264 codec licensing is the user’s responsibility.
- Cross-machine byte-identical output is not guaranteed; pin browser, driver, fonts, and FFmpeg when comparing hashes.
- Verification covers explicit expectations (visibility, framing, appearance order, single-axis movement), not pixel comparisons or open-ended semantic judgment. Caption contrast is sampled against rendered pixels, but no OCR or semantic caption review is performed.
- `fix` applies only structured `suggestedPatch` repairs from validation, not arbitrary runtime or expectation failures; review its reported remaining issues.
- Not a feature-complete replacement for Motion SDK, Remotion, or Rive.

---

## FAQ

**Do I need to know how to code?**
To *watch* the demo, no — open the live demo. To *make* a video, you edit a JSON file and run one command. The [beginner guide](#beginner-guide) explains every term, and `validate` tells you exactly what to fix if something is wrong.

**Is SceneProof free?**
Yes. MIT license. You can use it commercially, modify it, and share it. FFmpeg and H.264 licensing are separate and your responsibility.

**Does it upload my scenes or videos anywhere?**
No. Rendering happens locally. The browser context inside the renderer blocks every non-local network request, and the render server only listens on `127.0.0.1`.

**Why does it need Chromium and FFmpeg?**
Chromium is the renderer: it runs real Three.js WebGL2 code in software so the output matches what a browser shows and works without a GPU. FFmpeg encodes the PNG frames into a standard H.264 MP4 that plays everywhere.

**Can an AI agent use it?**
Yes. Run `sceneproof mcp` and point any MCP-capable assistant at it. The agent can fetch the schema, validate, check, verify against a brief, repair scenes with patch/fix, export formats and captions, render stills/video, and verify manifests — all through twelve tools.

**How is it different from using Three.js directly?**
Three.js is a library for drawing in the browser. SceneProof adds a strict scene contract, semantic validation, timeline checks in a real browser, deterministic stills/video, H.264 encoding, proof sheets, reports, hashes, a CLI, and an MCP server around it, so a scene can be reviewed and trusted — not just drawn.

**How is it different from Motion SDK?**
Motion SDK is a much broader Rust/wgpu 3D engine with many more features (physics, splats, terrain, film tools, skills). SceneProof is a deliberately small Node + Three.js renderer focused on a single validated, checked, proven product/launch video. See [Comparison](#comparison).

**Why did my hash change between two machines?**
Different GPUs, drivers, browser builds, fonts, or FFmpeg versions can change pixels or bytes. SceneProof records the environment in the report and guarantees repeatability for a pinned environment, not across all machines.

**Can I use my own 3D models?**
Yes, `.glb` and `.gltf` files placed inside the scene directory. Paths outside the directory, symlinks, and unsupported formats are rejected.

**Can I put HTML or CSS in an overlay?**
No, on purpose. Overlays are text-only and inserted with `textContent`, which keeps scenes safe to generate and review.

**Why are text overlays measured in design pixels?**
Overlay font sizes and padding are scaled from a 1080-pixel-tall canvas, so a scene looks consistent whether you render it at 720p, 1080p, or a square crop.

---

## Roadmap

SceneProof 0.1.0 shipped a complete, verified render-and-prove loop. The current unreleased work on `main` adds:

- **Brief-driven verification** — expectations files, `sceneproof verify`, `verify_scene` over MCP, and a pure evaluation engine with expected/actual output and traces.
- **Export presets, safe areas, and captions** — per-format dimensions/fps, protected entities, 11 runtime warning types including caption/contrast/entity safe-area checks, burned-in captions, SRT/VTT import/export, and `export` through CLI/MCP/API.
- **Transactional patches, structured fixes, and verifiable manifests** — RFC 6902 JSON Patch update steps with rollback and transcripts, automatic suggested-patch repair loops, artifact manifests, and `verify-artifact`.

Next candidates, not scheduled or promised: audio tracks, multi-scene composition, richer caption localization, and expanded material/geometry coverage. The current behavior and limits above are the source of truth.

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and review expectations, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community standards. For security issues, follow [SECURITY.md](SECURITY.md).

Development loop:

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build
```

The test suite includes headless Chromium renders and an FFmpeg encode, so Chromium and FFmpeg must be available. `npm test` builds the project first through Vitest global setup. Changes that affect validation, timeline behavior, or rendering should include tests and keep [REPORT.md](REPORT.md) honest. If you change user-facing behavior, update this README and the relevant page in `docs/`.

---

## License and acknowledgements

MIT © M0-AR. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Built with [Three.js](https://threejs.org/), [Playwright](https://playwright.dev/), [FFmpeg](https://ffmpeg.org/), [Zod](https://zod.dev/), the [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol), and the [Inter](https://rsms.me/inter/) typeface (bundled for deterministic overlay rendering).
