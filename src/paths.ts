import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));

export function packageRoot(): string {
  if (path.basename(path.dirname(here)) === "dist") return path.dirname(here);
  return path.resolve(here, "..");
}

export function packageVersion(): string {
  const packageJson = require(path.join(packageRoot(), "package.json")) as { version: string };
  return packageJson.version;
}

export function runtimeBundlePath(): string {
  return path.join(packageRoot(), "dist", "browser", "runtime.js");
}

export function fontPath(): string {
  return require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2");
}
