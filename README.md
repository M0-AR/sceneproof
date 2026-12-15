# SceneProof

SceneProof turns a declarative JSON scene into a verified PNG still or H.264 MP4. It is built for agents and automated pipelines: the scene contract is strict, rendering runs in pinned headless Chromium with software WebGL, and every video gets a proof sheet and a machine-readable report.

It is deliberately smaller than a general motion-design engine. There is no arbitrary scene JavaScript, no plugin runtime, and no native GPU requirement. The goal is a reliable local render loop that an agent can inspect, validate, and repeat.

![SceneProof render of the AURA One example](docs/aura-still.png)

## What it does

- Validates scenes against a strict versioned schema and semantic rules.
- Checks the timeline in a browser for off-screen entities, unsafe overlays, and overlapping overlays.
- Renders deterministic stills and videos with `THREE.WebGLRenderer` on SwiftShader.
- Encodes H.264 MP4 with system FFmpeg and writes a six-frame proof sheet plus a JSON report.
- Serves a local interactive preview.
- Exposes the same workflow through a Model Context Protocol (MCP) stdio server.

## Requirements

- Node.js 22.18 or newer.
- FFmpeg with `libx264` on `PATH`.
- Chromium installed for Playwright:
  ```bash
  npx playwright install chromium
  ```
  On a fresh Linux machine you may also need the system libraries installed by `npx playwright install --with-deps chromium`.

The tested baseline is Linux x64 with Chromium 1259, SwiftShader, and FFmpeg 8.0.1. Other platforms work, but byte-identical output is only expected when the browser, driver, fonts, and FFmpeg build are pinned.

## Install from source

```bash
npm install
npx playwright install chromium
npm run build
node dist/cli.js --version
```

The package is not published to npm yet. After a local install, use `node dist/cli.js` or link the binary:

```bash
npm link
sceneproof --version
```

## Quick start

```bash
node dist/cli.js validate examples/launch.json
node dist/cli.js check examples/launch.json --strict
node dist/cli.js still examples/launch.json --time 3 -o out/aura.png
node dist/cli.js render examples/launch.json -o out/aura.mp4 --strict
```

A successful render writes:

- `out/aura.mp4` — H.264, `yuv420p`, `+faststart`, no audio.
- `out/aura.proof.png` — six frames sampled across the timeline.
- `out/aura.report.json` — scene summary, runtime environment, checks, hashes, and output metadata.

Use `--keep-frames` to retain the rendered PNG sequence in `out/aura.frames/`.

![Six-frame proof sheet from the example render](docs/aura-proof.png)

## Commands

```text
sceneproof validate <scene.json> [--json]
sceneproof check <scene.json> [--json] [--strict] [--samples-per-second N] [--width N --height N]
sceneproof still <scene.json> --output <image.png> [--time S] [--width N --height N] [--json]
sceneproof render <scene.json> --output <video.mp4> [--strict] [--keep-frames] [--samples-per-second N] [--width N --height N] [--json]
sceneproof preview <scene.json> [--port N] [--json]
sceneproof schema [--out <file.json>]
sceneproof mcp
```

`--width` and `--height` must be supplied together and must be even integers from 16 to 4096. `--samples-per-second` is 0.25 to 30 and defaults to 4. `--strict` makes runtime warnings fail before any frames are rendered.

## A minimal scene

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

The full schema is available as JSON Schema draft 2020-12:

```bash
node dist/cli.js schema --out scene.schema.json
```

Scene coordinates are world units; camera and entity rotations are in degrees; times are seconds; overlay `x` and `y` are normalized to the canvas; overlay font sizes and padding are design pixels scaled from a 1080-pixel-tall canvas.

## MCP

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

Tools:

- `get_schema` — return the JSON Schema.
- `validate_scene` — static validation with JSON Pointer issue paths.
- `check_scene` — mount in Chromium and sample visibility warnings.
- `render_still` — write a PNG and return metadata plus image content.
- `render_video` — write MP4, proof sheet, and report.

All output and asset paths are resolved inside the server working directory, including symlink checks. A scene with model entities must pass `assetDir`; the directory is relative to the server working directory.

## API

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

`renderStill` and `renderVideo` require the built browser bundle at `dist/browser/runtime.js`. Run `npm run build` first when working from source.

## Determinism and verification

The renderer uses pinned Chromium flags, a fixed viewport, `deviceScaleFactor: 1`, UTC, `en-US`, reduced motion, and a request filter that blocks every non-local origin. Particles use seeded pseudo-random values. Each report records the Node, Playwright, Chromium, Three.js, WebGL, and FFmpeg versions plus SHA-256 hashes for the video and proof sheet.

This makes repeated runs on the same machine byte-identical. It does not guarantee byte-identical output across operating systems, GPU drivers, browser builds, or FFmpeg builds. Pin the environment when comparing hashes.

## Security model

- Scene JSON is data, not code.
- No custom shaders, scripts, or HTML are accepted.
- The render server binds to `127.0.0.1` on an ephemeral port.
- Non-local network requests are aborted in the browser.
- Model assets are restricted to `.glb` and `.gltf` under the scene directory; traversal and symlink escapes are rejected.
- MCP output and asset directories are confined to the server working directory.
- Overlay text is inserted with `textContent`.

## Limitations

- No audio, timeline compositing, or multi-scene editing.
- No arbitrary JavaScript, custom shaders, physics, or plugin system.
- Overlays are text-only; arbitrary HTML/CSS is intentionally unsupported.
- Declarative materials do not expose texture maps. GLB/GLTF models can carry their own textures.
- Software WebGL is slower than a GPU; long 1080p scenes take time.
- System FFmpeg is required. H.264 patent and codec licensing are the user's responsibility.
- This is not a feature-complete replacement for Motion SDK, Remotion, or Rive.

## Development

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build
```

The test suite includes headless Chromium renders and an FFmpeg encode, so both Chromium and FFmpeg must be available. `npm test` builds the project first through Vitest global setup.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
