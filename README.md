# SceneProof

[![License: MIT](https://img.shields.io/badge/license-MIT-4fd1ff.svg)](LICENSE)
[![Node.js 22.18+](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](package.json)
[![No Native Build](https://img.shields.io/badge/native%20build-not%20required-8b7bff.svg)](#requirements)
[![MCP Ready](https://img.shields.io/badge/MCP-stdio-ff7ac2.svg)](#mcp-server)
[![Tests: 37 passing](https://img.shields.io/badge/tests-37%20passing-brightgreen.svg)](REPORT.md)

**Turn a JSON scene into a proven PNG still or H.264 MP4 — validated, checked in a real browser, and shipped with a six-frame proof sheet, a machine-readable report, and SHA-256 hashes.**

[Live demo](https://m0-ar.github.io/sceneproof/) · [Verification report](REPORT.md) · [Scene schema](docs/assets/scene.schema.json) · [Contributing](CONTRIBUTING.md) · [License](LICENSE)

![SceneProof rendering the AURA One launch example](docs/media/launch.gif)

---

## Executive summary

Every AI-generated video needs trust. SceneProof is a local-first 3D motion renderer that turns one strict JSON document into a verified PNG still or H.264 MP4, then proves what was produced: a six-frame proof sheet, a JSON report, the exact runtime environment, and SHA-256 hashes of the video and proof sheet.

It is built for the agent era — a CLI, a Model Context Protocol (MCP) server, and a TypeScript API — but it is just as useful to a solo creator or a small team. There is no Rust toolchain, no native GPU requirement, no account, no cloud upload, and no arbitrary scene code. Validation catches mistakes before a browser opens; runtime checks catch text clipping, overlapping titles, and entities leaving the camera before a single video frame is encoded.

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
- **Check** — walk through the 33 runtime samples and the four warning rules that protect your video.
- **Proof** — view the six-frame proof sheet, its hashes, and the JSON report side by side.
- **MCP** — a guided walkthrough of the five Model Context Protocol tools and a captured session.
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
| **Render** | Draw the animation. A **still** is one PNG image at a chosen moment. A **video** is every frame drawn in order and encoded as an MP4. |
| **Headless browser** | A real Chromium browser with no window. It runs the same Three.js WebGL2 code a normal browser runs, with software rendering, so it works on servers and laptops without a GPU. |
| **FFmpeg** | The standard free tool that turns a sequence of PNG frames into an H.264 MP4 video file. |
| **Proof sheet** | One PNG image showing six frames from your video, arranged in a 3×2 grid. Glance at it and you can see the whole story. |
| **Hash (SHA-256)** | A short fingerprint of a file. If one pixel or byte changes, the fingerprint changes. Hashes let you compare renders and detect silent regressions. |
| **Report** | A JSON file written next to every video. It records what was rendered, with which versions of everything, plus the hashes. |
| **CLI** | Command line interface — you type a command like `sceneproof render scene.json -o out.mp4` in a terminal. |
| **MCP** | Model Context Protocol — a standard way for an AI assistant to call tools. SceneProof’s MCP server exposes validate, check, and render as tools an agent can use directly. |
| **Deterministic** | The same inputs produce the same output. SceneProof removes the usual sources of randomness (wall clock, unseeded particles, network requests) so repeated renders on the same machine match. |

### How it works, as a story

Imagine you ask an AI assistant: *“Make me an 8-second launch video for a chrome speaker called AURA One.”*

1. **The assistant writes a scene.** It writes a JSON recipe: a camera, a speaker built from cylinders, rings and spheres, a studio light, four text overlays, and tracks that move and fade things over eight seconds.
2. **SceneProof validates it.** It checks spelling of every field, that every object references a real material, that ids are unique, that keyframes are in order, and that model paths stay inside your folder. If something is wrong, you get a message with a JSON Pointer to the exact field and a hint for fixing it.
3. **SceneProof checks it.** It opens the scene in a headless Chromium browser and samples it four times per second (33 samples for an 8-second scene). It looks for overlays leaving the canvas, overlays inside the safe margin, overlapping overlays, and visible 3D objects outside the camera.
4. **SceneProof renders it.** It draws each of the 240 frames at 1280×720 into PNG images, encodes them with FFmpeg into an H.264 MP4, and builds a six-frame proof sheet.
5. **SceneProof proves it.** It writes a report with the video’s hash, the proof sheet’s hash, the versions of Node, Chromium, Three.js, WebGL, and FFmpeg, and the check results.

### What a professional does with it

- **You do not trust a video because it exists.** You trust it because you can see the proof sheet, read the report, rerun the command, and get the same hash.
- **You fix problems before they cost time.** Validation takes milliseconds. A strict check takes a couple of seconds and stops a bad render before any frames are drawn.
- **You keep the scene as data.** No scripts, no hidden code, no plugin that can do surprising things. The scene is a document you can review line by line.
- **You let agents do the boring part.** The MCP server gives an AI assistant the schema, validation, checking, stills, and video rendering as tools — so it can iterate without guessing.

That is the entire idea. Everything below is detail.

---

## What SceneProof does

```text
scene.json
   │
   ├─ validate ──► schema + semantic rules, JSON Pointer issues, codes, hints
   │
   ├─ check ─────► headless Chromium samples the timeline for 4 warning types
   │
   ├─ still ─────► one PNG at any time, any even size from 16 to 4096
   │
   ├─ render ────► PNG frames → H.264 MP4 (yuv420p, faststart)
   │                 + <name>.proof.png (6 frames, 3×2)
   │                 + <name>.report.json (environment, checks, hashes)
   │
   ├─ preview ───► interactive local preview in your browser
   │
   ├─ schema ────► JSON Schema draft 2020-12 for editors and agents
   │
   └─ mcp ───────► the same workflow as 5 MCP tools over stdio
```

### User stories

- **As an AI agent**, I call `get_schema`, then `validate_scene`, then `check_scene`, then `render_still` to look at a frame, fix issues, and `render_video` to produce the final MP4 plus report.
- **As a solo creator**, I keep my scene in one JSON file, run `sceneproof preview scene.json` to see it play, and `sceneproof render scene.json -o out/launch.mp4 --strict` to make the final video.
- **As a reviewer**, I open the proof sheet and the report. I can see every key moment of the video and verify its hash without running anything.
- **As a team running automation**, I use `--strict` so runtime warnings fail the build, and I compare still hashes across commits to catch visual regressions in the same environment.
- **As a learner**, I use the live demo pages — Studio, Timeline, Check, Proof, MCP, the 3D Lab, and the Quiz — to understand the pipeline by touching it.

---

## Features

### Strict scene validation, before anything renders

- Zod schemas use **strict objects**: misspelled or unknown fields are errors, not silently ignored.
- Every material, entity, overlay, and track has documented defaults, so a small scene is valid and a missing optional field behaves predictably.
- Semantic rules go beyond types: unique ids, reserved names, parent references (and parent cycles), material references, track targets and property compatibility, keyframe time order and bounds, value types per property, gradient stop order, canvas parity, camera/fog ranges, shadow map size, and more.
- Every issue carries a **stable code** (for example `track.time_order`, `entity.parent_cycle`, `material.missing`, `schema.unknown_property`), a **JSON Pointer path** to the exact field, a plain-language **message**, and usually a **hint** that tells you how to fix it.
- Model assets are restricted to `.glb` and `.gltf` **inside the scene’s directory**, with traversal and symlink-escape protection; missing assets are reported during validation.
- `sceneproof schema --out scene.schema.json` exports the input schema as **JSON Schema draft 2020-12** for editors, code generation, and agents.

### Runtime checks in a real browser

Some problems only exist once the scene is drawn. `check` mounts the scene in pinned headless Chromium with software WebGL2 and samples it across the timeline (default 4 samples per second, configurable from 0.25 to 30). It reports four warning types:

| Code | What it catches |
| --- | --- |
| `overlay-offscreen` | A visible text overlay extends outside the canvas. |
| `overlay-safe-area` | A visible text overlay enters the 5% safe margin. |
| `overlay-overlap` | Two visible overlays overlap by more than 15% of the smaller one’s area. |
| `entity-offscreen` | A visible mesh or model is fully outside the camera frustum. |

Each warning names the target, the time (or time range), and what to do about it. `--strict` turns any warning into a failure **before** the first video frame is written. The same check pass runs inside every `render`, and its result is stored in the report.

### Deterministic rendering

- Chromium runs with fixed flags: ANGLE + SwiftShader software rendering, sRGB color profile, hidden scrollbars, fixed viewport at device scale factor 1.
- The browser context uses UTC, `en-US`, reduced motion, and aborts every non-local network request.
- Particles use a seeded pseudo-random generator; there is no wall-clock or layout-dependent randomness in a scene.
- Every frame is rendered by evaluating the scene at an exact time `i / fps`, not by accumulating deltas.
- The proof sheet, report, and hashes are written for every video. Two independent still renders at the same size and time produce identical PNG bytes in the pinned environment (verified: SHA-256 `f5cb8013…`).

Byte-identical output across different operating systems, GPU drivers, browser builds, or FFmpeg builds is **not** promised. The report records the environment so comparisons are honest.

### Stills and H.264 video with proof

- **Stills:** one PNG at any time `t`, any even width/height between 16 and 4096. Output directories are created automatically.
- **Video:** every frame is rendered to PNG, then encoded with system FFmpeg using `libx264`, `-preset medium`, `-crf 18`, `yuv420p`, `+faststart`, no audio.
- **Proof sheet:** always six frames sampled evenly across the timeline (frames 0, 48, 96, 143, 191, 239 for a 240-frame video), each scaled to 640 px wide and arranged 3×2 in one PNG.
- **Report:** a JSON file beside the video with scene summary, runtime environment (Node, Playwright, Chromium, Three.js, WebGL renderer/vendor, FFmpeg), check results, output metadata, and SHA-256 hashes of both the video and the proof sheet.
- **`--keep-frames`** keeps the intermediate PNG sequence next to the video.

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

### Local interactive preview

`sceneproof preview scene.json` serves an interactive browser preview at a loopback-only URL printed in the terminal, with play/pause, timeline scrubbing, scene metadata, and runtime check results. It uses the same runtime and assets as rendering, so what you see is what you render.

### CLI, MCP, TypeScript API, and schema export

The same workflow is available four ways: the `sceneproof` CLI, a stdio MCP server with five tools, an importable TypeScript API (`validateScene`, `checkScene`, `renderStill`, `renderVideo`, `startSceneServer`), and JSON Schema export. All outputs and MCP paths are confined safely: the render server binds to `127.0.0.1` on an ephemeral port, MCP output stays inside its working directory, symlinks are checked, and the browser cannot reach the network.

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
node dist/cli.js still examples/launch.json --time 3 -o out/aura.png
node dist/cli.js render examples/launch.json -o out/aura.mp4 --strict
node dist/cli.js preview examples/launch.json
```

A successful render writes three files:

- `out/aura.mp4` — H.264, `yuv420p`, `+faststart`, no audio.
- `out/aura.proof.png` — six frames sampled across the timeline, 3×2 grid.
- `out/aura.report.json` — scene summary, runtime environment, checks, hashes, and output metadata.

Use `--keep-frames` to keep the rendered PNG sequence in `out/aura.frames/`.

The example scene, `examples/launch.json`, is a 1280×720, 30 fps, 8-second product launch for “AURA One” with 18 entities, 10 materials, 4 overlays, 13 tracks, 44 keyframes, and 33 runtime check samples.

![AURA One still rendered by SceneProof](docs/aura-still.png)

![Six-frame proof sheet from the AURA One example](docs/aura-proof.png)

---

## CLI reference

```text
sceneproof validate <scene.json> [--json]
sceneproof check <scene.json> [--json] [--strict] [--samples-per-second N] [--width N --height N]
sceneproof still <scene.json> --output <image.png> [--time S] [--width N --height N] [--json]
sceneproof render <scene.json> --output <video.mp4> [--strict] [--keep-frames] [--samples-per-second N] [--width N --height N] [--json]
sceneproof preview <scene.json> [--port N] [--json]
sceneproof schema [--out <file.json>]
sceneproof mcp
sceneproof --help | --version
```

| Command | What it does |
| --- | --- |
| `validate` | Checks JSON syntax, the strict schema, references, parenting, materials, tracks, and model assets. No browser required. |
| `check` | Validates, then mounts in headless Chromium and samples the timeline for visibility warnings. `--strict` makes warnings fail. |
| `still` | Validates and renders one PNG frame at `--time` (default 0). |
| `render` | Validates, checks, renders every frame, encodes the MP4, and writes the proof sheet and report. |
| `preview` | Serves an interactive browser preview on `127.0.0.1` at `--port` (0 picks a free port). |
| `schema` | Prints the scene JSON Schema (draft 2020-12, input form) or writes it with `--out`. |
| `mcp` | Runs the Model Context Protocol server over stdio. |

**Global options:** `-o, --output <path>`, `-t, --time <seconds>`, `--width N --height N` (even integers 16–4096, supplied together), `--samples-per-second N` (0.25–30, default 4), `--strict`, `--keep-frames`, `--json`, `--out <file>`, `--port N`, `-h, --help`, `-v, --version`.

Exit codes: `0` on success, `1` when validation, strict checks, or rendering fail, `2` for usage errors. `--json` prints machine-readable output on stdout for scripts and agents.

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
| `validate_scene` | read-only | Strict validation with JSON Pointer issue paths, stable codes, and hints. Optional `assetDir` checks model files. |
| `check_scene` | read-only | Validates, mounts in headless Chromium, samples the timeline, and reports overlay/entity warnings. `strict=true` makes warnings fail. |
| `render_still` | writes | Validates, renders one PNG at `time`, writes it inside the server working directory, and returns metadata plus the PNG image content. |
| `render_video` | writes | Validates, checks, renders every frame, encodes MP4 with FFmpeg, and writes the proof sheet and report beside the output. |

Notes:

- Output paths and `assetDir` are resolved inside the server’s working directory with symlink checks; paths outside are rejected.
- A scene with model entities must pass `assetDir`; it is relative to the server working directory.
- A captured demo session is available at [docs/assets/mcp.session.json](docs/assets/mcp.session.json) with its rendered still at [docs/assets/mcp-still.png](docs/assets/mcp-still.png) (a 960×540 frame at t = 3.2 s).
- Tool annotations mark the first three tools read-only/idempotent and the render tools as write operations, so clients can ask for confirmation appropriately.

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

`renderStill` and `renderVideo` require the built browser bundle at `dist/browser/runtime.js`. Run `npm run build` first when working from source. The package exports the schema, validation helpers, renderer functions, and the preview server starter.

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
      │ MCP  src/mcp  │            │ report.json          │
      └───────────────┘            └──────────────────────┘
```

| File | Responsibility |
| --- | --- |
| `src/schema.ts` | Strict Zod scene schema, defaults, JSON Schema export, 19 easings. |
| `src/validate.ts` | Static validation: schema issues with codes/paths/hints, parenting, materials, tracks, model paths, file loading helpers. |
| `src/browser/runtime.ts` | Three.js scene assembly, PBR materials, lights, shadows, particles, GLB/GLTF loading, overlays, deterministic timeline evaluation, runtime checks. |
| `src/server.ts` | Loopback HTTP server with CSP, runtime/font/scene routes, sanitized model assets, traversal and symlink defenses. |
| `src/renderer.ts` | Playwright session management, checks, still/video rendering, FFmpeg encoding, proof sheet, report, hashes. |
| `src/preview.ts` | Interactive local preview page: play/pause, scrub, metadata, check results. |
| `src/cli.ts` | The `sceneproof` command. |
| `src/mcp.ts` | MCP stdio server with five tools and path confinement. |
| `scripts/build.mjs` | Builds TypeScript declarations/CLI and bundles the browser runtime with esbuild. |
| `docs/` | Static live demo and interactive pages, deployed to GitHub Pages from `main` → `/docs`. |
| `test/` | Vitest suite: interpolation, validation, server/security, headless renders, MCP. |

Design choices worth knowing:

- **Data, not code.** A scene is JSON. No custom shaders, scripts, HTML overlays, or plugins.
- **One runtime.** Preview, stills, checks, and video all use the same Three.js runtime and pinned Chromium, so they agree.
- **Proof is part of the product.** Hashes, environment, proof sheet, and report are written automatically by `render`, not bolted on later.
- **Small surface.** A few thousand lines of TypeScript, five runtime dependencies, no native modules.

---

## Verification and evidence

All results below were produced on 2026-12-15 on Linux x64 (Node v24.15.0, Chromium 160.0.8195.19, SwiftShader WebGL 2, FFmpeg 8.0.1). Full details and reproduction steps are in [REPORT.md](REPORT.md).

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 5 test files, 37 tests passed |
| `npm run build` | Passed; `dist/browser/runtime.js` 637.5 KB |
| `npm pack` | 42 files, 227.1 KB tarball, 956.4 KB unpacked |
| Strict 1280×720 render | 8 s, 30 fps, 240 frames, exit 0 in 38.2 s |
| FFprobe | H.264, 1280×720, `yuv420p`, 30/1 fps, 240 frames, 8.0 s |
| Video SHA-256 | `a73cc8dc23bbf090cb5ebf4b5b6dd3a340aaa740f9c9755b72858a82b39b4cd7` (546,556 bytes) |
| Proof sheet SHA-256 | `cabc827cc6c1329c90a4f1e95dd10963f7d9980ba710b8627d3e7f816c50eba8` (404,786 bytes) |
| Runtime check | 33 samples, 0 warnings, strict mode enabled |
| Deterministic stills | Two separate 1280×720 stills at t = 3 were byte-identical (`f5cb8013…`) |
| Packaged install | Clean tarball install validated and rendered a still; bundled font and runtime resolved |
| MCP stdio session | Listed all five tools; schema 54,480 bytes; example validated `ok: true` |

Reproduce the core loop:

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build

node dist/cli.js validate examples/launch.json
node dist/cli.js check examples/launch.json --strict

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
| Verification | Strict validation, runtime checks, proof sheet, report, SHA-256 hashes | Validation with suggested patches, predicate-based `verify` with trace, determinism and golden images | React testing ecosystem; render pipeline | Interactive preview |
| Export | PNG still, H.264 MP4; fixed 16:9 or custom even dimensions | MP4/GIF/PNG sequences, social presets, safe areas, captions, motion blur, seamless-loop checks | Video/audio compositions | Interactive/interactive video formats |
| 3D scope | 8 primitives, PBR materials, lights/shadows, fog, particles, GLB/GLTF text overlays | Large engine surface: physics, splats, terrain, water, modelling kit, characters, film tools | Whatever React/Three.js code you write | 2D/vector interactive animation |
| Install footprint | 227 KB packed tarball; five runtime dependencies | Large engine packages (core ~28.8 MB unpacked at the time observed) | npm packages + browser | App + runtime |
| License | MIT | MIT OR Apache-2.0 | Free for small teams; paid tiers for larger use | Free tier; paid tiers |
| Best for | Agent-authored single 3D product/launch videos that must be inspected and proven | Teams that need a full 3D engine with many features and agent tooling | React teams making data-driven or code-driven videos | Designers making interactive animations |

**Choose SceneProof when** you want a strict, small, inspectable loop: one JSON scene in, one validated MP4 plus proof sheet, report, and hashes out, with no native build and no cloud dependency. **Choose a broader engine when** you need physics, Gaussian splats, terrain, water, modelling tools, rich materials, audio, or a full editing timeline. SceneProof does not pretend to match those engines feature for feature; it competes on trust, simplicity, and a proof-first workflow. See [REPORT.md](REPORT.md#6-comparison-with-motion-sdk) for the detailed comparison.

---

## Limitations and non-goals

- No audio, transitions, editing timeline, or multi-scene compositing.
- No arbitrary JavaScript, custom shaders, physics, or plugin system.
- Overlays are text-only; arbitrary HTML/CSS is intentionally unsupported.
- Declarative materials do not expose texture-map fields; GLB/GLTF models can carry their own textures.
- Software WebGL is slower than a GPU; long 1080p scenes take time.
- System FFmpeg is required, and H.264 codec licensing is the user’s responsibility.
- Cross-machine byte-identical output is not guaranteed; pin browser, driver, fonts, and FFmpeg when comparing hashes.
- Checks cover visibility and layout safety, not whether the motion matches a written brief — expectation-based verification is on the roadmap.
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
Yes. Run `sceneproof mcp` and point any MCP-capable assistant at it. The agent can fetch the schema, validate, check, render a still to inspect, and render the final video with proof — all through five tools.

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

SceneProof 0.1.0 is a complete, verified render-and-prove loop. Planned next, informed by real agent workflows:

- **Brief-driven verification** — write expectations such as “the title appears before the subtitle” or “the hero stays in frame” and check them against the sampled timeline, with expected/actual output.
- **Export presets and safe areas** — 1:1, 9:16, and social presets with per-format safe margins and optional captions.
- **Incremental patches** — stream changes to a scene as JSON Patch operations, validating each step so the last good scene stays on screen.

Nothing on this list is promised for 0.1.0; the current behavior and limits are described above.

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
