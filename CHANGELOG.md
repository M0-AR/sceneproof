# Changelog

All notable changes to SceneProof are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Planned

- Brief-driven timeline verification with expected versus actual results.
- Export presets for square and vertical formats with safe-area checks.
- Incremental JSON Patch updates with per-step validation.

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
- CI workflow, issue and pull request templates, contribution guide, security policy, code of conduct, and citation metadata.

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
