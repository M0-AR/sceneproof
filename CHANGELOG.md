# Changelog

All notable changes to SceneProof are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Brief-driven timeline verification: expectations files (version 1, up to 200 checks) with `visible`, `hidden`, `staysInFrame`, `appearsBefore`, and `moves` expectation types, semantic validation with JSON Pointer issues, and pure evaluation returning expected versus actual, hints, and per-sample traces.
- `sceneproof verify <scene.json> --expect <expectations.json>` with `--json`, `--trace`, `--samples-per-second`, and dimension options; sampling merges the runtime check grid with every expectation window boundary; exit code 1 when any expectation fails.
- Runtime timeline probe exposed by the browser runtime (`probe()`) reporting overlay and caption presence, frame containment, visibility, active words, and entity positions without changing render behavior.
- MCP tool `verify_scene` (read-only) and `examples/launch.expect.json` with eight verified expectations.
- Export presets: up to 12 per scene with unique `id`, even dimensions 16–4096, optional fps 1–120, and per-preset `safeArea` insets (0–0.45, defaults 0.05) plus up to 500 protected mesh/model `entityIds`; semantic rules for duplicates, odd dimensions, frame limits, margin sums, unknown/duplicate/group entities, and `suggestedPatch` repairs for odd dimensions.
- Captions: up to 500 non-overlapping timed cues with `position` (`bottom`, `top`, `center`), `style` (`minimal`, `bold-pop`, `boxed`, `karaoke`), color, optional background, wrapping (`maxCharsPerLine`, `maxLines`), readability (`maxCps`, `minDuration`), font size, optional word timings for karaoke, semantic validation, and active-cue rendering burned into video.
- SRT and WebVTT support: `toSrt`, `toVtt`, `parseCaptionFile`, `parseSrt`, `parseVtt`, `cuesToCaptions`, active caption/word helpers, CLI `captions` export/import, MCP `export_captions` and `import_captions`, and automatic subtitle output in `export`.
- Expanded runtime checks to eleven warning types: `overlay-offscreen`, `overlay-safe-area`, `overlay-clipped`, `overlay-contrast`, `overlay-overlap`, `caption-offscreen`, `caption-safe-area`, `caption-clipped`, `caption-contrast`, `entity-offscreen`, and `entity-safe-area`, with sampled caption contrast and rendered-backdrop contrast, safer clipping measurement, and runtime `suggestedPatch` for movable overlay layouts.
- `exportScene` plus CLI `export <scene.json> --out <dir>` and MCP `export_scene`: render every preset as stills (default midpoint or `--time`) or full videos, per-preset safe areas and reports, nested video manifests, caption SRT/VTT files, aggregate `export.manifest.json`, and `--strict` abort behavior.
- Artifact manifests: version 1 `sceneproof.manifest` written beside videos and in export directories with scene hash, build options, assets, environment, aggregate checks, and subject paths/sizes/media types/SHA-256; `verifyArtifactManifest`, CLI `verify-artifact`, and MCP `verify_artifact` recheck structure, path confinement, existence, bytes, and hashes.
- Transactional JSON Patch: RFC 6902 engine (`add`, `remove`, `replace`, `move`, `copy`, `test`) with JSON Pointer escaping and canonical hashing, labeled update steps, per-step validation, optional strict runtime checks, rollback on failure, hashed transcripts, and atomic writes; CLI `patch` and MCP `patch_scene`.
- Structured fix loop: `fixDocuments`, CLI `fix`, and MCP `fix_scene` repeatedly apply `suggestedPatch` repairs from scene validation (and expectation validation when provided), with cycle detection, step limits, remaining-issue reporting, and atomic output only when valid and changed; validation now supplies suggested patches for unknown properties, numeric bounds, and odd canvas/export dimensions.
- `docs/llms.txt` compact agent guide, refreshed README/MCP/preview docs, regenerated `docs/assets/scene.schema.json`, `docs/assets/runtime.js`, and a real 12-tool, 9-call `docs/assets/mcp.session.json`.
- Public TypeScript exports for patching, transactions, fixes, captions, contrast, artifact manifests, export, and supporting helpers.
- Browser runtime `mount` parses input scenes through `SceneSchema`, so raw scene JSON with omitted defaults mounts correctly and the demo pages can render `docs/assets/launch.json` directly.

### Verified

- `npm run typecheck`, 10 test files and 74 tests, and `npm run build` pass; browser runtime 1,105.5 KB (1,132,030 bytes); `npm pack` contains 67 files.
- Strict 1280x720 render: 240 frames, 33 check samples, 0 warnings, 8.0 seconds, exit 0 in 37.8 s; video hash `a73cc8dc…` and proof hash `cabc827c…` unchanged from 0.1.0.
- Final video manifest verified all 3 subjects; appending one byte to the MP4 failed with exit 1 and `artifact.subject_size_mismatch`.
- CLI smoke coverage for patch success, failed multi-step rollback, structured fix, captions SRT/VTT round-trip, still/video export presets, and manifest tamper detection.
- Real MCP stdio session listed all 12 tools and recorded 9 passing calls; `verify_scene` passed 8 of 8 expectations across 33 samples; still hash `4c91e3c2…` reproduced.

### Security

- Patch transactions validate from an intact scene, isolate each step, and roll back on operation/validation/runtime failure so failed updates return the original scene and write no output.
- Artifact verification rejects absolute paths, `..` traversal, symlink escapes, non-regular files, size mismatches, and SHA-256 mismatches.
- All new MCP write paths (`patch_scene`, `fix_scene`, `export_scene`, `export_captions`) are confined to the server working directory with existing-component realpath checks.

## [0.1.0] - 2026-12-15

First public release.

### Added

- Strict Zod scene schema (version 1) with material, entity, overlay, camera, light, background, fog, look, and track definitions, plus JSON Schema draft 2020-12 export.
- Static validation with JSON Pointer issue paths, stable error codes, messages, hints, parent-cycle and track rules, model path confinement, and asset existence checks.
- Headless Chromium runtime checks for off-screen overlays, safe-margin intrusions, overlapping overlays, and off-camera entities, with configurable sampling and strict mode.
- Deterministic PNG still rendering and H.264 MP4 video rendering through FFmpeg (`libx264`, `yuv420p`, CRF 18, `+faststart`, no audio).
- Six-frame proof sheet, JSON report with environment details, and SHA-256 hashes for the video and proof sheet on every render.
- Loopback interactive preview with play/pause, timeline scrubbing, scene metadata, and runtime check results.
- CLI with `validate`, `check`, `still`, `render`, `preview`, `schema`, and `mcp` commands.
- MCP stdio server exposing `get_schema`, `validate_scene`, `check_scene`, `render_still`, and `render_video` with path confinement and tool annotations.
- TypeScript API exporting schema, validation, renderer, and preview server helpers.
- AURA One example scene (`examples/launch.json`): 1280×720, 30 fps, 8 seconds, 18 entities, 4 overlays, 13 tracks, 10 materials.
- Static live demo in `docs/` with a landing page, tabbed product demo, seven interactive pages, a Three.js learning lab with voice narration, and a quiz.
- Research and verification report (`REPORT.md`) with measured results and reproduction steps.
- Issue and pull request templates, contribution guide, security policy, code of conduct, and citation metadata.

### Verified

- `npm run typecheck`, 37 tests across 5 files, and `npm run build` pass.
- Strict 1280×720 example render: 240 frames, 33 check samples, 0 warnings, 8.0 seconds, 546,556 bytes.
- FFprobe confirms H.264, 1280×720, `yuv420p`, 30/1 fps, 240 frames, 8.0 seconds.
- Repeated 1280×720 stills at t = 3 are byte-identical in the pinned environment.
- Packed tarball installs in a clean directory and renders with bundled font and browser runtime.
- Packaged MCP stdio server lists all five tools, returns the scene schema, and validates the example scene.

### Security

- Scene JSON is data only: no custom shaders, scripts, HTML overlays, or plugins.
- Render server binds to `127.0.0.1` on an ephemeral port with a Content-Security-Policy.
- Browser sessions abort non-local network requests.
- Model assets are limited to `.glb`/`.gltf` inside the scene directory with traversal and symlink-escape checks.
- MCP outputs and asset directories are confined to the server working directory.

[Unreleased]: https://github.com/M0-AR/sceneproof/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/M0-AR/sceneproof/releases/tag/v0.1.0
