# SceneProof: research, design, and verification report

Date: 2026-12-16

## 1. Executive summary

SceneProof is a local-first 3D motion renderer for agent-authored scenes. It accepts one strict JSON document, validates it, checks the timeline in a pinned headless browser, and renders a PNG still, H.264 MP4, or multi-preset export with captions, a six-frame proof sheet, a machine-readable report, and a verifiable SHA-256 manifest. It can also verify a brief, apply transactional RFC 6902 patches, run a structured fix loop, and import or export SRT/VTT captions. The same workflow is available through a TypeScript API, a CLI, and a Model Context Protocol (MCP) stdio server with twelve tools.

The project was built as a focused alternative to Motion SDK `0.3.1`, not as a feature-parity clone. Motion is a broad Rust/wgpu engine with its own scene model, docs, skills, plugins, and rendering pipeline. SceneProof is deliberately narrower: declarative Three.js scenes, strict validation, browser runtime checks, system FFmpeg encoding, and proof-oriented output. It requires no Rust toolchain and no native GPU, but it does require Node.js, Chromium, and FFmpeg.

Final local verification (v0.1.0 release plus the unreleased features currently on `main`):

- TypeScript typecheck passed.
- 10 test files and 74 tests passed in 7.28 seconds.
- A strict 1280x720, 8-second, 240-frame render completed in 37.8 seconds on the test machine.
- Runtime checks sampled 33 timeline points with 0 warnings across eleven warning types.
- FFprobe confirmed H.264, 1280x720, `yuv420p`, 30/1 fps, 240 frames, 8.0 seconds.
- Two independent 1280x720 stills were byte-identical (`f5cb8013...`).
- The final 67-file npm tarball installed in a clean directory; the installed CLI validated the example and rendered a 64x64 still whose SHA-256 matched a direct source run.
- A real stdio MCP session listed all twelve tools and captured nine passing calls covering validation, checking, verification, patching, fixing, captions, export, artifact verification, and rendering.
- Brief verification passed all 8 expectations across 33 samples; CLI smoke coverage passed for export presets, captions round-trip, patch success, multi-step patch rollback, structured fix, and artifact tamper detection.
- The final video manifest verified all three subjects; appending one byte to the MP4 made `verify-artifact` exit 1 with `artifact.subject_size_mismatch`.

The main caveats are that SceneProof is not a general video editor, has no audio or arbitrary scene code, supports bounded single-language timed captions rather than a full localization workflow, and does not claim byte-identical output across different machines. It is a reliable, inspectable render-and-prove loop for a constrained class of 3D product and launch videos.

## 2. Problem and positioning

Agent-generated motion graphics often fail in ways that are hard to see from source alone: text clips the frame, an object falls outside the camera, a model path escapes the project, or a render succeeds but produces an unplayable file. General-purpose engines expose enormous surface area, while hosted video tools can hide the render environment and make deterministic verification difficult.

SceneProof makes the following tradeoffs:

- **Data, not code.** A scene is JSON. There are no custom shaders, scripts, HTML overlays, or plugin hooks.
- **Validate before rendering.** Static schema and semantic checks run before a browser opens.
- **Check the timeline.** The runtime samples overlay and entity visibility across the scene.
- **Prove the output.** Every video gets a proof sheet and a report with environment and hashes.
- **Keep it local.** The render server binds to loopback, blocks non-local requests, and confines assets to the scene directory.
- **Stay installable.** The implementation is TypeScript plus Three.js, using Playwright's Chromium and system FFmpeg.

## 3. What was built

| Area | Implementation |
| --- | --- |
| Scene contract | `src/schema.ts`: strict Zod schema, defaults, JSON Schema export, 19 easings, captions and export presets |
| Validation | `src/validate.ts`: JSON Pointer issues, stable codes, hints, `suggestedPatch`, parenting/cycles, materials, tracks, model paths, caption and export safe-area rules |
| Browser runtime | `src/browser/runtime.ts`: Three.js WebGL2, PBR materials, lights, shadows, particles, GLB/GLTF, overlays, captions, WebGL helpers, eleven runtime warning types |
| Render server | `src/server.ts`: loopback HTTP, CSP, runtime/font/scene routes, sanitized assets, traversal and symlink defenses |
| Renderer | `src/renderer.ts`: Playwright session, still/check/verify/video/export, captions burn-in and sidecars, FFmpeg, proof sheet, reports, manifests, hashes |
| Verification | `src/verify.ts`: expectation schemas, semantic validation, file loading, evaluation engine with expected/actual/hints/traces; `src/probe.ts`: probe types |
| Patches and fixes | `src/patch.ts`: RFC 6902 JSON Patch and JSON Pointer; `src/transaction.ts`: atomic validated update steps, rollback and transcripts; `src/fix.ts`: bounded structured suggested-patch loop |
| Captions and contrast | `src/captions.ts`: wrapping, CPS, active cues/words, SRT/VTT parse and encode; `src/contrast.ts`: CSS color parsing and WCAG contrast |
| Artifacts | `src/artifact.ts`: scene asset hashing, manifest subjects, path-safe manifest verification |
| Preview and docs | `src/preview.ts`: interactive local preview; `docs/llms.txt`: compact agent guide; static live-demo pages |
| CLI | `src/cli.ts`: 13 commands — `validate`, `check`, `verify`, `still`, `render`, `export`, `patch`, `fix`, `captions`, `verify-artifact`, `preview`, `schema`, `mcp` |
| MCP | `src/mcp.ts`: MCP 2026-07-28 tools (twelve) with path confinement, structured failures, and annotations |
| Package | `scripts/build.mjs`, TypeScript declarations, 1,105.5 KB browser bundle (1,132,030 bytes), executable CLI, 67-file tarball |

The example scene is `examples/launch.json`: a 1280x720, 30 fps, 8-second AURA One product launch with 18 entities, 4 text overlays, 13 tracks, and 10 materials.

## 4. Verification evidence

Final commands below were run from `/home/md/src/sceneproof` on 2026-12-16; the adoption snapshot and earlier exploratory checks retain the dates noted in their sections.

### 4.1 Static checks and tests

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed in 0.33 s |
| `npm test` | 10 files, 74 tests passed in 7.28 s |
| `npm run build` | Passed; `dist/browser/runtime.js` 1,105.5 KB (1,132,030 bytes) |
| `npm pack` | 67 files, 393,215 bytes tarball (384.0 KB), 1,771,168 bytes unpacked (1,729.7 KB) |

Test coverage includes easing/interpolation, schema and semantic validation, caption/export constraints, expectation validation and evaluation, HTTP serving and path traversal, headless still and video rendering, runtime checks and contrast, headless verification sampling, proof/report generation, RFC 6902 patch and update-step transactions with rollback, structured fix loops, caption parsing/wrapping/SRT/VTT round-trip, export presets and manifests, artifact tamper detection, and MCP tool listing, validation, verification, confinement, and rendering.

### 4.2 Strict 720p render

Command:

```bash
node dist/cli.js render examples/launch.json \
  -o /tmp/sceneproof-final2/launch.mp4 \
  --strict --json
```

Result:

- Exit code: 0
- Wall time: 37.82 s (re-runs after the verification and feature changes produced identical bytes and hashes)
- Output: 1280x720, 30 fps, 240 frames, 8.0 s, 546,556 bytes
- Video SHA-256: `a73cc8dc23bbf090cb5ebf4b5b6dd3a340aaa740f9c9755b72858a82b39b4cd7`
- Proof sheet: 404,786 bytes, SHA-256 `cabc827cc6c1329c90a4f1e95dd10963f7d9980ba710b8627d3e7f816c50eba8`
- Runtime check: 33 samples, 0 warnings, strict mode enabled
- Manifest: `/tmp/sceneproof-final2/launch.manifest.json`, 3 subjects; `verify-artifact` returned `ok: true`, checked 3, 0 issues
- Tamper test: appending one byte to `/tmp/sceneproof-tamper/launch.mp4` made `verify-artifact` exit 1 with `artifact.subject_size_mismatch`

FFprobe:

```json
{
  "codec_name": "h264",
  "width": 1280,
  "height": 720,
  "pix_fmt": "yuv420p",
  "r_frame_rate": "30/1",
  "nb_frames": "240",
  "duration": "8.000000"
}
```

The rendered still is at `docs/aura-still.png`; the proof sheet is at `docs/aura-proof.png`.

### 4.3 Deterministic stills

Two separate `still` runs at 1280x720 and t=3 produced 387,610-byte PNGs with the same SHA-256:

`f5cb8013f7a16df8ed341413a5ce46a5bc6fc12ddcc7fbc0590a7d120207d088`

The same 64x64 t=3 still rendered from the final installed tarball produced SHA-256 `bc6230fc162eb8d65aaac03510652558f8b8d551a66429a7a8a8f99868fcb01e` (5,699 bytes), matching a direct render of the same scene, time, and size. This confirms that package-relative runtime and font resolution work after installation.

### 4.4 Packaged install

The final 67-file, 393,215-byte tarball was installed into an empty project with `--ignore-scripts` (`found 0 vulnerabilities`). The installed binary reported `0.1.0`, validated `examples/launch.json` with `ok: true` and 0 issues, and rendered a 64x64 t=3 still that matched the direct-run hash. This verifies that `dist`, `examples`, the font, the browser bundle, and the CLI's relative paths survive packaging after the new modules were added.

### 4.5 MCP stdio

A real `StdioClientTransport` launched `node dist/cli.js mcp`. Results:

- Tools: `get_schema`, `validate_scene`, `check_scene`, `verify_scene`, `render_still`, `render_video`, `patch_scene`, `fix_scene`, `export_scene`, `export_captions`, `import_captions`, `verify_artifact`
- Read-only tools: `get_schema`, `validate_scene`, `check_scene`, `verify_scene`, `import_captions`, `verify_artifact`; writing tools: `render_still`, `render_video`, `patch_scene`, `fix_scene`, `export_scene`, `export_captions`
- Schema: 59,646 bytes, draft 2020-12
- Example validation: `ok: true`
- Verification: 8 of 8 expectations passed across 33 samples
- Summary: 1280x720, 30 fps, 8 s, 240 frames, 18 entities, 4 overlays, 13 tracks, 10 materials

The final capture in `docs/assets/mcp.session.json` (160,194 bytes, generated 2026-12-16) came from a real stdio server and recorded nine passing calls: `validate_scene` (11 ms), `check_scene` (1,402 ms), `verify_scene` (1,722 ms), `patch_scene` (5 ms), `fix_scene` (3 ms), `export_captions` (1 ms), `export_scene` (1,595 ms), `verify_artifact` (5 ms), and `render_still` (1,076 ms). The render wrote `docs/assets/mcp-still.png`: 960x540, 245,041 bytes, SHA-256 `4c91e3c244fc705917ba22ae99fa22dd8e8f6ccf6951bfd9132a3bab79eaf6d6`. Scenes are passed as JSON objects; all output, export, and `assetDir` paths are confined inside the server working directory. The in-process MCP tests additionally verify tool listing and annotations, structured validation failures, path confinement for writing tools, patch conflict rollback, fix application, caption import/export, export manifests, artifact verification, still PNG image content, and passing, failing, and invalid expectations.

### 4.6 CLI workflow smoke coverage

A focused fixture set in `/tmp/sp-smoke` exercised the new commands end to end through `dist/cli.js`:

- Stills export: `export --mode stills` exited 0 in 6.73 s. Square 64x64 and wide 64x32 stills were written, SRT and VTT subsequences matched the generated captions, per-preset reports were present, and `export.manifest.json` verified 6 subjects.
- Video export: `export --mode videos --strict` exited 0 in 7.78 s. Square (64x64, 18 frames, 2,390 bytes, SHA-256 prefix `d4070496`) and wide (64x32, 18 frames, 2,272 bytes, prefix `0b049ca4`) videos each carried proof/report/manifest outputs; the check sampled 18 points with 0 warnings, and `verify-artifact` verified 10 subjects including nested manifests.
- Captions: SRT and VTT export files were produced (0.12 s and 0.10 s), imported back into a caption array with defaults, and re-exported to VTT (63 bytes) with the cue text and window preserved.
- Patch success: replacing `/meta/title` exited 0 in 0.13 s, applied 1 step, wrote the result, and recorded transcript SHA-256 prefix `f2b0bd09`.
- Patch failure: a two-step update whose second step shrank the canvas below an overlay's bounds exited 1 in 0.21 s, rolled back (`rolledBack: true`), reported `failedStep: 1` and `schema.too_small`, restored the original title, and wrote no output file.
- Fix: a scene with one unknown root property and odd 65x65 canvas exited 0 in 0.26 s, applied two fixes, reported `remainingIssues: []`, `sceneChanged: true`, and wrote a scene that revalidated cleanly. A broken expectations fixture reported `/expect/expectations/1/to_exist` and wrote no output.
- Artifact verification: the final launch manifest verified 3 subjects; a copy with one byte appended to `launch.mp4` exited 1 with `artifact.subject_size_mismatch`.

### 4.7 Earlier checks

- The 180p 240-frame render passed strict checks and FFprobe.
- Model loading was exercised with a generated `test/fixtures/cube.glb` and `test/fixtures/model-scene.json`.
- Preview was loaded manually in Chromium; the runtime reported ready, the canvas was 1280x720, and scene metadata rendered.
- The HTTP test suite covers preview-only assets, runtime/font/scene routes, HEAD metadata, method rejection, model assets, no-scene-directory behavior, traversal attempts, and symlink escapes.

### 4.8 Brief-driven verification

`examples/launch.expect.json` contains eight expectations against the AURA One example: overlay visibility windows for eyebrow, headline, subtitle, and footer, headline before subtitle order, footer hidden early and visible late, the aura rising on `y` by at least 0.06 during 0-4 s, and the body staying in frame through the full scene.

Command:

```bash
node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json
```

Result: exit code 0, 8 expectations passed across 33 samples. The aura check measured `y` change 0.07 (0 -> 0.07); headline first became visible at 0.75 s and subtitle at 1.25 s. A deliberately failing expectations file returned exit code 1 with three failures, each showing expected, actual, an actionable hint, and a per-sample trace; an expectations file with an unknown target, a group target, an overlay target for `moves`, a duplicate id, and an inverted window returned exit code 1 with five validation errors and JSON Pointer paths. Re-running the strict 1280x720 render after adding the probe produced the same video and proof hashes as v0.1.0, confirming that check and render behavior did not change.

## 5. Architecture and design decisions

### 5.1 Schema and validation

The schema is strict at every level. Unknown fields are errors, not silently ignored. IDs are constrained, colors are hex, dimensions are bounded, and duration is capped at 600 seconds with 36,000 frames. Captions are capped at 500 cues and export presets at 12 per scene. Semantic validation adds checks that Zod cannot express: duplicate IDs, parent references, cycles, missing materials, unsafe model paths, track target/property mismatches, key order, value shape, caption timing/wrapping/reading-speed/word-timing rules, export dimension parity, margin sums, protected entity references, and frame limits.

Issues use JSON Pointer paths and stable codes, hints, and optionally structured `suggestedPatch` operations, so an agent can repair a scene without parsing prose. Suggested patches are emitted for common mechanical failures such as unknown properties, numeric bounds, and odd canvas/export dimensions. Example: a duration error points at `/duration`; an unknown root key points at the key.

### 5.2 Rendering

The renderer uses Three.js `WebGLRenderer` on WebGL2, not WebGPU. WebGPU remains less predictable in headless environments, and Three's WebGPURenderer falls back to WebGL2 in many configurations, so choosing WebGL2 directly makes the tested path explicit. Chromium is launched with SwiftShader flags for software rendering, fixed viewport and device scale, UTC, `en-US`, reduced motion, and an origin allowlist. External requests are aborted.

The browser bundle is built with esbuild and served from a loopback HTTP server rather than injected as a data URL. This keeps module loading, font loading, and GLB asset loading on standard browser paths.

### 5.3 Encoding and proof

Frames are rendered at `i / fps` and encoded by system FFmpeg with `libx264`, `-preset medium`, `-crf 18`, `yuv420p`, `+faststart`, and no audio. A six-frame proof sheet is generated with FFmpeg `hstack`/`vstack`. Each video render writes `name.mp4`, `name.proof.png`, `name.report.json`, and `name.manifest.json`. Reports record the Node, Playwright, Chromium, Three.js, WebGL, and FFmpeg versions, the check result, output metadata, and SHA-256 hashes; manifests pin the scene hash, options, assets, check result, and named output subjects.

Using system FFmpeg avoids bundling a codec binary and puts H.264 licensing responsibility on the user or distributor. This is the same practical tradeoff Motion documents for its `--encoder ffmpeg` path.

### 5.4 Brief-driven verification

Verification is split into three layers so it can be tested and reused without a browser: `src/verify.ts` validates expectations statically against the scene and evaluates them against a list of probes (pure functions), `src/browser/runtime.ts` exposes `probe()` returning presence, frame containment, visibility, and world positions for overlays and entities, and `src/renderer.ts` merges the check sampling grid with every expectation window boundary before driving the session. `visible` means opacity above 0.05 and inside the frame; groups have no visibility of their own and overlays have no 3D position, so those targets are rejected statically.

### 5.5 MCP

The server uses `@modelcontextprotocol/server@2.5.0` and `@modelcontextprotocol/client@2.5.0`, which implement MCP spec 2026-07-28. The older `@modelcontextprotocol/sdk@1.x` line only covered 2025-11-25, so the v2 packages were chosen. Tool input schemas are Zod objects. Six tools are annotated read-only and idempotent (`get_schema`, `validate_scene`, `check_scene`, `verify_scene`, `import_captions`, `verify_artifact`); six write files (`render_still`, `render_video`, `patch_scene`, `fix_scene`, `export_scene`, `export_captions`). Scenes and expectations are passed as JSON objects, not paths. Output, export, manifest, and asset paths are resolved inside the server working directory with realpath checks at every existing path component. Structured tool failures return normal JSON results with `ok: false`, issues, and rollback/remaining-issue state rather than hiding them in prose.

### 5.6 Runtime checks and contrast

Runtime checks mount the scene in headless Chromium and sample the timeline (default 4 per second, configurable 0.25–30) without changing rendered pixels. Eleven warning types cover overlays (`offscreen`, `safe-area`, `clipped`, `contrast`, `overlap`), captions (`offscreen`, `safe-area`, `clipped`, `contrast`), and entities (`offscreen`, `safe-area`). Overlay and caption bounds are checked against the frame, configured safe margins, clipping ancestry, overlap, and projected model bounds for protected mesh/model entity IDs. `src/contrast.ts` parses CSS colors, composites alpha, computes relative luminance, and checks sampled backdrop contrast against WCAG minima (4.5:1 normal text, 3:1 large text); caption contrast is evaluated against rendered pixels. Warnings carry sample times, stable codes, hints, and, where safe, runtime `suggestedPatch` repairs such as moving an overlay into the safe area. `strict` turns any warning into failure before frames are encoded.

### 5.7 Export presets and captions

Scenes can declare up to 12 export presets, each with a unique ID, even `width`/`height` from 16 to 4096, optional `fps` 1–120, and a `safeArea` with `top`, `right`, `bottom`, `left` insets from 0 to 0.45 (default 0.05) plus up to 500 protected existing mesh/model `entityIds`. Opposite margins must sum below 0.9; groups and unknown entities are rejected. `exportScene` renders every preset in either `stills` mode (default midpoint, or an explicit `time` valid only for stills) or `videos` mode (each preset's full timeline), applying each preset's safe area and checks. It writes per-preset outputs and reports, nested video manifests, an aggregate `export.manifest.json`, and SRT/VTT sidecars when captions exist; `strict` aborts on warnings.

Captions support up to 500 non-overlapping timed cues with configurable bottom/top/center position, minimal/bold-pop/boxed/karaoke style, color, optional background, line wrapping (`maxCharsPerLine`, `maxLines`), duration and reading-speed bounds (`minDuration`, `maxCps`), font size, and optional ordered word timings for karaoke highlighting. Semantic validation rejects overlapping, out-of-bounds, too-fast, over-long, or malformed word-timed cues. Active captions are burned into video frames; exports also write `.srt`/`.vtt`; `parseCaptionFile`/`parseSrt`/`parseVtt` and `cuesToCaptions` import subtitles back into caption objects with generated IDs and defaults.

### 5.8 Transactional JSON Patch and structured fixes

`src/patch.ts` implements RFC 6902 JSON Patch (`add`, `remove`, `replace`, `move`, `copy`, `test`) with JSON Pointer escaping and canonical JSON hashing. `src/transaction.ts` applies labeled update steps sequentially to a working scene: after every step it can run static validation and optional strict browser checks, stops on any issue, restores the original scene on failure, records per-step before/after hashes and statuses in a transcript with a transcript SHA-256, and performs an atomic write only after the whole transaction succeeds. CLI `patch` and MCP `patch_scene` accept either one RFC 6902 operation array or labeled steps, support `--dry-run`, and never emit partial output.

`src/fix.ts` applies structured `suggestedPatch` operations from validation to the scene (and optional expectations) in a bounded loop with cycle/step-limit protection. It reports applied fixes, remaining issues, before/after hashes, and whether the scene or expectations changed. CLI `fix` and MCP `fix_scene` write only when the result is valid and changed; fixes address mechanical validation errors, not arbitrary runtime or expectation failures.

### 5.9 Artifact manifests

Video renders and export directories write version 1 `sceneproof.manifest` files containing tool version, scene SHA-256, summary counts, options, asset hashes, builder environment (Node, Playwright, browser, Three.js, WebGL, FFmpeg), check result, and subjects with kind/path/bytes/media type/SHA-256. Aggregate export manifests include stills, videos, proofs, reports, captions, and nested manifests. `verifyArtifactManifest` (CLI `verify-artifact`, MCP `verify_artifact`) rechecks structure, path confinement, symlink/regular-file status, byte sizes, and hashes without re-rendering, and returns per-subject expected/actual results plus stable issue codes such as `artifact.subject_size_mismatch`.

## 6. Comparison with Motion SDK

The following is a research snapshot, not a benchmark of engineering quality. Motion SDK is a much larger project with a different scope.

| Dimension | Motion SDK 0.3.1 | SceneProof 0.1.0 + unreleased main |
| --- | --- | --- |
| Engine | Rust + wgpu/WebGPU | TypeScript + Three.js WebGL2/WebGL |
| Distribution | npm `@motion-sdk/core` and `@motion-sdk/scene`; ~28.8 MB unpacked for core | npm tarball 384.0 KB (67 files); Node CLI plus browser bundle |
| Native build | Rust toolchain for source builds | No native build; Node + Chromium + FFmpeg |
| Scene model | Motion scene model, Rust crates, JS packages, skills, plugins | Strict JSON schema with materials, entities, overlays, tracks, captions, export presets |
| Encoding | OpenH264 from source by default; optional system FFmpeg | System FFmpeg with libx264; PNG stills, MP4, multi-preset exports, SRT/VTT |
| Editing | Motion scene model and tooling | Transactional RFC 6902 JSON Patch, rollback transcripts, bounded suggested-patch fixes |
| Verification | Docs include determinism guidance and MCP/skills surface | Eleven runtime warning types incl. caption/contrast/entity safe areas, brief verification with traces, artifact manifests |
| Scope | Broad 3D engine and agent tooling | Narrow validate/check/verify/patch/export/prove loop |
| License | MIT OR Apache-2.0 | MIT |

Observed Motion SDK adoption on 2026-12-15:

- GitHub: 32 stars, 4 forks, 12 open issues/PRs, default branch `main`, updated 2026-12-14.
- npm: `@motion-sdk/core@0.3.1`, 2,461 downloads in the week of 2026-12-08 to 2026-12-14, 28,846,684 bytes unpacked.
- npm publication was observed for `core` and `scene`; broader package names were not available at the time of research.
- The repository is dual-licensed MIT OR Apache-2.0.
- Motion's README documents that H.264 export has patent considerations and that its default OpenH264 build from source is not covered by Cisco's prebuilt-binary royalty arrangement.

Motion's docs also include performance and model-quality claims, including a tuned 0.5B scene-model benchmark reported at 87% versus Opus 5 at 52%. These are vendor claims; this project did not independently reproduce them. Likewise, Motion's determinism documentation does not by itself prove byte-identical output across machines.

The honest conclusion is not that SceneProof is better. Motion is the broader engine. SceneProof is smaller and more constrained, with a stronger built-in proof, export, and safe-edit loop for the specific case of a single declarative product/launch video.

## 7. Competitive context

- **Remotion** is a mature React-based video framework. Its licensing page lists free use for small teams and paid creator/automation/enterprise tiers, including per-render automation pricing. SceneProof is not a React compositor and does not attempt timeline editing.
- **Rive** is an interactive motion-design tool with a free tier and paid collaboration tiers. SceneProof is code-first and render-first, not an interactive design authoring environment.
- **HyperFrames** (HeyGen, Apache-2.0) is an agent-oriented HTML-to-MP4 system with very large GitHub adoption (~106k stars observed). Its authoring model is HTML/CSS, while SceneProof uses a constrained 3D JSON scene and native 3D entities.
- **Three.js WebGPURenderer** can fall back to WebGL2, which is one reason SceneProof deliberately targets WebGL2 as the tested baseline.
- **MCP 2026-07-28** requires valid JSON Schema for tool inputs, supports optional output schemas and annotations, and emphasizes trust and safety. SceneProof follows that shape.
- **Playwright** documents that screenshots vary by OS, browser, and hardware. SceneProof therefore records the environment and hashes, and promises repeatability only for a pinned environment.

## 8. Security and reliability properties

- Loopback-only render server with an ephemeral port.
- CSP on renderer and preview HTML.
- No arbitrary scene code, shaders, scripts, HTML, or plugin runtime.
- Overlay and caption text inserted with `textContent`; SRT/VTT are parsed as data, never executed or injected as HTML.
- Non-local browser requests aborted.
- Model assets restricted to `.glb`/`.gltf` under the scene directory.
- Path traversal, encoded traversal, and symlink escapes rejected for render outputs, exports, captions, and assets.
- MCP write paths and `assetDir` confined to the server working directory; scene arguments are JSON objects, not file paths.
- Patch transactions isolate each step, validate from an intact scene, roll back on operation/validation/runtime failure, and write no partial result; fix writes only valid, changed scenes.
- Artifact verification rejects absolute paths, `..` traversal, symlink escapes, non-regular files, size mismatches, and SHA-256 mismatches.
- Strict checks cover eleven warning types and can abort a render or export before output frames are written.
- Bounded schema limits (500 entities, 100 overlays, 500 captions, 12 export presets, 36,000 frames) keep work and inputs constrained.
- Reports, proof sheets, and manifests make regressions and tampering visible.

## 9. Limitations and non-goals

- No audio, editing timeline, transitions, or multi-scene compositing.
- No custom shaders, scripts, physics, or plugin runtime.
- Text-only overlays and single-language timed captions; no arbitrary HTML/CSS, per-character styling beyond karaoke word highlighting, translation workflow, or speech recognition.
- Export presets are limited to 12 per scene and share the scene timeline; there is no interactive per-preset re-layout.
- No texture-map fields in declarative materials; model-native textures are supported through GLB/GLTF.
- Software WebGL is slower than a GPU, especially at 1080p and above and when exporting multiple video presets.
- Cross-machine byte-identical output is not guaranteed.
- Verification checks explicit expectations (visibility, framing, appearance order, single-axis movement), not pixel comparisons or open-ended semantics; caption contrast is sampled but no OCR or caption quality review is performed.
- `fix` applies only structured `suggestedPatch` repairs from validation, not arbitrary runtime or expectation failures.
- System FFmpeg and its codec licensing are external dependencies.
- Not feature-complete relative to Motion SDK, Remotion, or Rive.
- The scene language is intentionally small; new geometry or material features require code changes.

## 10. Research method and source reliability

Sources were checked through the GitHub API, npm registry and downloads API, official documentation pages, primary standards/specifications, and the Motion SDK repository clone. Counts and prices are snapshots and can change. The report distinguishes observed facts from vendor claims from this project's own measurements. Primary specifications used for the feature work were RFC 6902 for JSON Patch, WCAG 2.2 contrast minima, BBC subtitle readability guidance, and the SLSA v1.2 provenance model.

Search-tool limitations encountered during the work:

- DuckDuckGo searches hit CAPTCHA/anomaly responses.
- The configured SearXNG endpoint failed with a network error.
- Some MCP search/research tools were not exposed in the session.
- GSD tooling failed because a configured module path was missing.
- Context7 was used for Three.js, Playwright, and the MCP TypeScript SDK.

The final report does not rely on the failed search paths. It does rely on primary sources (GitHub, npm, official docs) and labels Motion's benchmark and performance claims as vendor-reported.

No Motion SDK source code was copied into SceneProof. Motion was cloned and built only for comparison and compatibility research.

## 11. Reproduce the verification

```bash
cd /home/md/src/sceneproof
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build

node dist/cli.js validate examples/launch.json
node dist/cli.js check examples/launch.json --strict
node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json

node dist/cli.js still examples/launch.json \
  -o /tmp/sceneproof-final2/still-a.png \
  --time 3 --width 1280 --height 720
node dist/cli.js still examples/launch.json \
  -o /tmp/sceneproof-final2/still-b.png \
  --time 3 --width 1280 --height 720
sha256sum /tmp/sceneproof-final2/still-a.png /tmp/sceneproof-final2/still-b.png

node dist/cli.js render examples/launch.json \
  -o /tmp/sceneproof-final2/launch.mp4 \
  --strict --json
node dist/cli.js verify-artifact /tmp/sceneproof-final2/launch.manifest.json --json

ffprobe -v error -select_streams v:0 \
  -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames \
  -show_entries format=duration,size \
  -of json /tmp/sceneproof-final2/launch.mp4

# Additional workflow commands (scene-with-exports.json needs at least one export preset
# and captioned.json needs at least one caption; edits.json and broken.json are sample inputs):
node dist/cli.js export scene-with-exports.json --out /tmp/sceneproof-final2/export --mode stills --json
node dist/cli.js captions captioned.json -o /tmp/sceneproof-final2/launch.vtt --json
node dist/cli.js patch examples/launch.json --patch edits.json -o /tmp/sceneproof-final2/patched.json --dry-run --json
node dist/cli.js fix broken.json -o /tmp/sceneproof-final2/fixed.json --dry-run --json

npm pack --dry-run --json
```

`examples/launch.json` has no captions or export presets, so `captions` and `export` return a clear error unless the scene defines them. `examples/launch.expect.json` is shipped for the `verify` command above. The MCP capture can be reproduced with `node dist/cli.js mcp` or inspected in `docs/assets/mcp.session.json`; the capture script used for the docs is intentionally outside the repository.

## 12. References

1. Motion SDK repository: https://github.com/brainfish-ai/motion
2. Motion SDK README and licensing notes: https://github.com/brainfish-ai/motion/blob/main/README.md
3. Motion SDK docs: https://motionsdk.dev/docs
4. Motion SDK benchmarks and comparison: https://motionsdk.dev/docs/guides/benchmarks
5. `@motion-sdk/core` on npm: https://www.npmjs.com/package/@motion-sdk/core
6. npm downloads API: https://api.npmjs.org/downloads/point/last-week/@motion-sdk/core
7. Remotion licensing and pricing: https://www.remotion.dev/docs/license/pricing
8. Rive pricing: https://rive.app/pricing
9. HyperFrames: https://github.com/heygen-com/hyperframes
10. Three.js WebGPURenderer manual: https://threejs.org/manual/pages/webgpurenderer
11. MCP 2026-07-28 tools specification: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
12. MCP TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk
13. Playwright visual comparisons: https://playwright.dev/docs/test-snapshots
14. Three.js: https://github.com/mrdoob/three.js
15. Playwright: https://github.com/microsoft/playwright
16. Inter font: https://github.com/rsms/inter
17. Zod: https://github.com/colinhacks/zod
18. FFmpeg: https://ffmpeg.org/
19. BBC Subtitle Guidelines: https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles/
20. WCAG 2.2 Contrast (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
21. RFC 6902 JSON Patch: https://www.rfc-editor.org/info/rfc6902/
22. SLSA v1.2 Build Provenance: https://slsa.dev/spec/v1.2/build-provenance
