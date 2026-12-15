# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |
| Earlier | No |

## Reporting a vulnerability

Please report security issues privately through GitHub Security Advisories:

https://github.com/M0-AR/sceneproof/security/advisories/new

Do not open a public issue, discussion, or pull request for a vulnerability. Include:

- A description of the problem and its impact.
- Steps to reproduce, ideally with a minimal scene JSON or command.
- Affected version and environment (OS, Node, Chromium, FFmpeg).
- Any suggested fix or mitigation you have in mind.

This is a volunteer-maintained project, so responses are best-effort. You will receive an acknowledgement when the report is reviewed, and credit in the advisory if you wish.

## Security model

SceneProof is designed to render untrusted scene data locally without executing it:

- Scenes are JSON data only. There are no custom shaders, scripts, HTML overlays, or plugin hooks.
- Overlay text is inserted with `textContent`.
- The render server binds to `127.0.0.1` on an ephemeral port and applies a Content-Security-Policy.
- The headless browser context aborts every non-local network request.
- Model assets are restricted to `.glb` and `.gltf` under the scene directory; traversal, encoded traversal, and symlink escapes are rejected.
- MCP output and asset directories are confined to the MCP server working directory.
- FFmpeg is invoked as an external process with argument arrays, not through a shell.

Out of scope: vulnerabilities in Chromium, FFmpeg, Three.js, or other third-party dependencies should be reported to their maintainers. Codec licensing and the trustworthiness of scene files you choose to render are the user's responsibility.

## Release integrity

Release artifacts are built from tagged commits and include SHA-256 hashes in the render reports and release notes.
