# SceneProof: research, design, and verification report

Date: 2026-12-15

## 1. Executive summary

SceneProof is a local-first 3D motion renderer for agent-authored scenes. It accepts one strict JSON document, validates it, checks the timeline in a pinned headless browser, and renders a PNG still or H.264 MP4 with a six-frame proof sheet and a machine-readable report. The same workflow is available through a CLI and a Model Context Protocol (MCP) stdio server.

The project was built as a focused alternative to Motion SDK `0.3.1`, not as a feature-parity clone. Motion is a broad Rust/wgpu engine with its own scene model, docs, skills, plugins, and rendering pipeline. SceneProof is deliberately narrower: declarative Three.js scenes, strict validation, browser runtime checks, system FFmpeg encoding, and proof-oriented output. It requires no Rust toolchain and no native GPU, but it does require Node.js, Chromium, and FFmpeg.

Final local verification:

- TypeScript typecheck passed.
- 5 test files and 37 tests passed.
- A strict 1280x720, 8-second, 240-frame render completed in 38.2 seconds on the test machine.
- Runtime checks sampled 33 timeline points with 0 warnings.
- FFprobe confirmed H.264, 1280x720, `yuv420p`, 30/1 fps, 240 frames, 8.0 seconds.
- Two independent 1280x720 stills were byte-identical (`f5cb8013...`).
- The packed npm tarball installed in a clean directory; the installed CLI validated the example and rendered a still.
- The packaged stdio MCP server listed all five tools, returned the draft 2020-12 schema, and validated the example scene.

The main caveat is that SceneProof is not a general video editor, does not support audio or arbitrary scene code, and does not claim byte-identical output across different machines. It is a reliable, inspectable render loop for a constrained class of 3D product and launch videos.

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
| Scene contract | `src/schema.ts`: strict Zod schema, defaults, JSON Schema export, 19 easings |
| Validation | `src/validate.ts`: JSON Pointer issues, stable codes, parenting/cycles, materials, tracks, model paths |
| Browser runtime | `src/browser/runtime.ts`: Three.js WebGL2, PBR materials, lights, shadows, particles, GLB/GLTF, overlays, checks |
| Render server | `src/server.ts`: loopback HTTP, CSP, runtime/font/scene routes, sanitized assets, traversal and symlink defenses |
| Renderer | `src/renderer.ts`: Playwright session, still/check/video, FFmpeg, proof sheet, JSON report, hashes |
| Preview | `src/preview.ts`: interactive local preview with play/pause, scrub, metadata, and check results |
| CLI | `src/cli.ts`: `validate`, `check`, `still`, `render`, `preview`, `schema`, `mcp` |
| MCP | `src/mcp.ts`: MCP 2026-07-28 tools with path confinement and annotations |
| Package | `scripts/build.mjs`, TypeScript declarations, 637.5 KB browser bundle, executable CLI |

The example scene is `examples/launch.json`: a 1280x720, 30 fps, 8-second AURA One product launch with 18 entities, 4 text overlays, 13 tracks, and 10 materials.

## 4. Verification evidence

All commands were run from `/home/md/src/sceneproof` on 2026-12-15.

### 4.1 Static checks and tests

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 5 files, 37 tests passed in 3.05 s |
| `npm run build` | Passed; `dist/browser/runtime.js` 637.5 KB |
| `npm pack` | 42 files, 227.1 KB tarball, 956.4 KB unpacked |

Test coverage includes easing/interpolation, schema and semantic validation, HTTP serving and path traversal, headless still and video rendering, proof/report generation, MCP tool listing, MCP validation, MCP output confinement, and MCP still rendering.

### 4.2 Strict 720p render

Command:

```bash
node dist/cli.js render examples/launch.json \
  -o /tmp/sceneproof-final/launch.mp4 \
  --strict --json
```

Result:

- Exit code: 0
- Wall time: 38.245 s
- Output: 1280x720, 30 fps, 240 frames, 8.0 s, 546,556 bytes
- Video SHA-256: `a73cc8dc23bbf090cb5ebf4b5b6dd3a340aaa740f9c9755b72858a82b39b4cd7`
- Proof sheet: 404,786 bytes, SHA-256 `cabc827cc6c1329c90a4f1e95dd10963f7d9980ba710b8627d3e7f816c50eba8`
- Runtime check: 33 samples, 0 warnings, strict mode enabled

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

The same 64x64 still rendered from the installed tarball produced SHA-256 `bc6230fc162eb8d65aaac03510652558f8b8d551a66429a7a8a8f99868fcb01e`, matching a direct render of the same scene and size. This confirms that package-relative runtime and font resolution work after installation.

### 4.4 Packaged install

The tarball was installed into an empty project with `--ignore-scripts`. The installed binary reported `0.1.0`, validated `examples/launch.json`, and rendered a 64x64 still successfully. This verifies that `dist`, `examples`, the font, the browser bundle, and the CLI's relative paths survive packaging.

### 4.5 MCP stdio

A real `StdioClientTransport` launched `node dist/cli.js mcp`. Results:

- Tools: `get_schema`, `validate_scene`, `check_scene`, `render_still`, `render_video`
- Schema: 54,480 bytes, draft 2020-12
- Example validation: `ok: true`
- Summary: 1280x720, 30 fps, 8 s, 240 frames, 18 entities, 4 overlays, 13 tracks, 10 materials

The in-process MCP tests additionally verify that `render_still` rejects an output path outside the working directory and that a valid render returns both text metadata and PNG image content.

### 4.6 Earlier checks

- The 180p 240-frame render passed strict checks and FFprobe.
- Model loading was exercised with a generated `test/fixtures/cube.glb` and `test/fixtures/model-scene.json`.
- Preview was loaded manually in Chromium; the runtime reported ready, the canvas was 1280x720, and scene metadata rendered.
- The HTTP test suite covers preview-only assets, runtime/font/scene routes, HEAD metadata, method rejection, model assets, no-scene-directory behavior, traversal attempts, and symlink escapes.

## 5. Architecture and design decisions

### 5.1 Schema and validation

The schema is strict at every level. Unknown fields are errors, not silently ignored. IDs are constrained, colors are hex, dimensions are bounded, and duration is capped at 600 seconds with 36,000 frames. Semantic validation adds checks that Zod cannot express: duplicate IDs, parent references, cycles, missing materials, unsafe model paths, track target/property mismatches, key order, and value shape.

Issues use JSON Pointer paths and stable codes, so an agent can repair a scene without parsing prose. Example: a duration error points at `/duration`; an unknown root key points at the key.

### 5.2 Rendering

The renderer uses Three.js `WebGLRenderer` on WebGL2, not WebGPU. WebGPU remains less predictable in headless environments, and Three's WebGPURenderer falls back to WebGL2 in many configurations, so choosing WebGL2 directly makes the tested path explicit. Chromium is launched with SwiftShader flags for software rendering, fixed viewport and device scale, UTC, `en-US`, reduced motion, and an origin allowlist. External requests are aborted.

The browser bundle is built with esbuild and served from a loopback HTTP server rather than injected as a data URL. This keeps module loading, font loading, and GLB asset loading on standard browser paths.

### 5.3 Encoding and proof

Frames are rendered at `i / fps` and encoded by system FFmpeg with `libx264`, `-preset medium`, `-crf 18`, `yuv420p`, `+faststart`, and no audio. A six-frame proof sheet is generated with FFmpeg `hstack`/`vstack`. The report records the Node, Playwright, Chromium, Three.js, WebGL, and FFmpeg versions, the check result, output metadata, and SHA-256 hashes.

Using system FFmpeg avoids bundling a codec binary and puts H.264 licensing responsibility on the user or distributor. This is the same practical tradeoff Motion documents for its `--encoder ffmpeg` path.

### 5.4 MCP

The server uses `@modelcontextprotocol/server@2.5.0` and `@modelcontextprotocol/client@2.5.0`, which implement MCP spec 2026-07-28. The older `@modelcontextprotocol/sdk@1.x` line only covered 2025-11-25, so the v2 packages were chosen. Tool input schemas are Zod objects; annotations distinguish read-only validation from write-producing renders. Output and asset paths are resolved inside the server working directory with realpath checks at every existing path component.

## 6. Comparison with Motion SDK

The following is a research snapshot, not a benchmark of engineering quality. Motion SDK is a much larger project with a different scope.

| Dimension | Motion SDK 0.3.1 | SceneProof 0.1.0 |
| --- | --- | --- |
| Engine | Rust + wgpu/WebGPU | TypeScript + Three.js WebGL2/WebGL |
| Distribution | npm `@motion-sdk/core` and `@motion-sdk/scene`; ~28.8 MB unpacked for core | npm tarball 227.1 KB; Node CLI plus browser bundle |
| Native build | Rust toolchain for source builds | No native build; Node + Chromium + FFmpeg |
| Scene model | Motion scene model, Rust crates, JS packages, skills, plugins | Strict JSON schema with materials, entities, overlays, tracks |
| Encoding | OpenH264 from source by default; optional system FFmpeg | System FFmpeg with libx264 |
| Verification | Docs include determinism guidance and MCP/skills surface | Built-in runtime checks, proof sheet, report, hashes |
| Scope | Broad 3D engine and agent tooling | Narrow validate/check/render/prove loop |
| License | MIT OR Apache-2.0 | MIT |

Observed Motion SDK adoption on 2026-12-15:

- GitHub: 32 stars, 4 forks, 12 open issues/PRs, default branch `main`, updated 2026-12-14.
- npm: `@motion-sdk/core@0.3.1`, 2,461 downloads in the week of 2026-12-08 to 2026-12-14, 28,846,684 bytes unpacked.
- npm publication was observed for `core` and `scene`; broader package names were not available at the time of research.
- The repository is dual-licensed MIT OR Apache-2.0.
- Motion's README documents that H.264 export has patent considerations and that its default OpenH264 build from source is not covered by Cisco's prebuilt-binary royalty arrangement.

Motion's docs also include performance and model-quality claims, including a tuned 0.5B scene-model benchmark reported at 87% versus Opus 5 at 52%. These are vendor claims; this project did not independently reproduce them. Likewise, Motion's determinism documentation does not by itself prove byte-identical output across machines.

The honest conclusion is not that SceneProof is better. Motion is the broader engine. SceneProof is smaller and more constrained, with a stronger built-in proof loop for the specific case of a single declarative product/launch video.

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
- No arbitrary scene code, shaders, scripts, or HTML.
- Overlay text inserted with `textContent`.
- Non-local browser requests aborted.
- Model assets restricted to `.glb`/`.gltf` under the scene directory.
- Path traversal, encoded traversal, and symlink escapes rejected.
- MCP output/asset paths confined to the server working directory.
- Strict checks can abort a render before any frames are written.
- Reports and hashes make regressions visible.

## 9. Limitations and non-goals

- No audio, editing timeline, transitions, or multi-scene compositing.
- No custom shaders, scripts, physics, or plugin runtime.
- Text-only overlays; no arbitrary HTML/CSS.
- No texture-map fields in declarative materials; model-native textures are supported through GLB/GLTF.
- Software WebGL is slower than a GPU, especially at 1080p and above.
- Cross-machine byte-identical output is not guaranteed.
- System FFmpeg and its codec licensing are external dependencies.
- Not feature-complete relative to Motion SDK, Remotion, or Rive.
- The scene language is intentionally small; new geometry or material features require code changes.

## 10. Research method and source reliability

Sources were checked through the GitHub API, npm registry and downloads API, official documentation pages, and the Motion SDK repository clone. Counts and prices are snapshots and can change. The report distinguishes observed facts from vendor claims and from this project's own measurements.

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

node dist/cli.js still examples/launch.json \
  -o /tmp/sceneproof-final/still-a.png \
  --time 3 --width 1280 --height 720

node dist/cli.js render examples/launch.json \
  -o /tmp/sceneproof-final/launch.mp4 \
  --strict --json

ffprobe -v error -select_streams v:0 \
  -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames \
  -show_entries format=duration,size \
  -of json /tmp/sceneproof-final/launch.mp4
```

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
