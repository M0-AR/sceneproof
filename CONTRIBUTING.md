# Contributing to SceneProof

Thanks for your interest. SceneProof is intentionally small and proof-oriented; contributions that keep it focused are the most valuable.

## Development setup

Requirements: Node.js 22.18 or newer, FFmpeg with `libx264`, and Chromium for Playwright.

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
npm run build
```

The test suite runs headless Chromium renders and an FFmpeg encode, so Chromium and FFmpeg must be on the machine. `npm test` builds the project first through Vitest global setup.

To work on the live demo pages, serve `docs/` locally:

```bash
python3 -m http.server 4317 --bind 127.0.0.1 --directory docs
```

Then open `http://127.0.0.1:4317/preview.html`.

## Making changes

- Match the existing TypeScript style and project conventions; keep dependencies minimal.
- Add or update tests for behavior changes. Validation, timeline, rendering, and MCP changes should be covered by the suite in `test/`.
- Keep the scene format data-only. Do not add custom scripts, shaders, HTML overlays, or plugin execution to scenes.
- If you change validation codes, issue shapes, report fields, or output behavior, update `README.md`, `REPORT.md`, `CHANGELOG.md`, and the relevant page under `docs/`.
- Do not commit build output (`dist/`), secrets, or private assets.
- Run `npm run typecheck`, `npm test`, and `npm run build` before opening a pull request, and paste the results into the pull request template.

## Reporting bugs and requesting features

Use the issue templates. For a bug, include the SceneProof version, your environment, the exact command, and a minimal scene JSON if possible. For a feature request, describe the problem first and keep the scope aligned with the project's non-goals (see the README).

## Security

Do not open public issues for vulnerabilities. Follow [SECURITY.md](SECURITY.md).

## Code of conduct

Participation is covered by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the MIT License.
