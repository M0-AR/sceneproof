import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { chmodSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const browserDir = path.join(dist, "browser");

await rm(dist, { recursive: true, force: true });
await mkdir(browserDir, { recursive: true });

await build({
  entryPoints: [path.join(root, "src/browser/runtime.ts")],
  outfile: path.join(browserDir, "runtime.js"),
  bundle: true,
  format: "iife",
  globalName: "SceneProof",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  legalComments: "eof",
  logLevel: "info",
});

const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tscBin, "-p", path.join(root, "tsconfig.build.json")], {
  cwd: root,
  stdio: "inherit",
});

chmodSync(path.join(dist, "cli.js"), 0o755);

console.log("Built dist/browser/runtime.js and Node entrypoints in dist/");
