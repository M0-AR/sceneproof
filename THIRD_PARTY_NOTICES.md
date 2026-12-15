# Third-party notices

SceneProof is MIT-licensed. It depends on the following projects. The license text for each project is available in its distribution.

## Runtime dependencies

| Project | License | Upstream |
| --- | --- | --- |
| three.js | MIT | https://github.com/mrdoob/three.js |
| Playwright | Apache-2.0 | https://github.com/microsoft/playwright |
| Zod | MIT | https://github.com/colinhacks/zod |
| Inter (via `@fontsource-variable/inter`) | SIL Open Font License 1.1 | https://github.com/rsms/inter |
| Model Context Protocol TypeScript SDK (`@modelcontextprotocol/server`, `@modelcontextprotocol/client`) | Apache-2.0 | https://github.com/modelcontextprotocol/typescript-sdk |

## Development dependencies

| Project | License | Upstream |
| --- | --- | --- |
| esbuild | MIT | https://github.com/evanw/esbuild |
| TypeScript | Apache-2.0 | https://github.com/microsoft/TypeScript |
| Vitest | MIT | https://github.com/vitest-dev/vitest |
| `@types/node` | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| `@types/three` | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |

## Codec and font notes

- H.264 encoding is delegated to the system FFmpeg binary. FFmpeg builds and H.264 patent licensing are the responsibility of the user or distributor.
- The bundled Inter font is distributed under the SIL Open Font License 1.1. The font file is copied into the build output from `@fontsource-variable/inter`.
- SceneProof does not include or copy source code from Motion SDK. Motion SDK was reviewed as a separate project for comparison only.
