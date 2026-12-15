import { execFileSync } from "node:child_process";
import path from "node:path";

export function setup(): void {
  const root = process.cwd();
  execFileSync(process.execPath, [path.join(root, "scripts/build.mjs")], {
    cwd: root,
    stdio: "pipe",
  });
}
