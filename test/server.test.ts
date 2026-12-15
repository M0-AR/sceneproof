import { request } from "node:http";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSceneServer, type SceneServer } from "../src/server.js";
import { loadSceneFile } from "../src/validate.js";
import type { Scene } from "../src/schema.js";

const examples = path.join(process.cwd(), "examples");
const fixtures = path.join(process.cwd(), "test", "fixtures");

const loaded = loadSceneFile(path.join(examples, "launch.json"));
if (!loaded.ok || !loaded.scene) throw new Error("launch example failed to load");
const scene: Scene = loaded.scene;

function rawRequest(port: number, pathname: string, method = "GET"): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path: pathname, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("scene server", () => {
  let server: SceneServer;
  let previewServer: SceneServer;
  let symlinkRoot: string;

  beforeAll(async () => {
    server = await startSceneServer({ scene, sceneDir: fixtures, preview: false });
    previewServer = await startSceneServer({ scene, sceneDir: fixtures, preview: true });
    symlinkRoot = mkdtempSync(path.join(os.tmpdir(), "sceneproof-server-"));
    symlinkSync(path.join(process.cwd(), "package.json"), path.join(symlinkRoot, "leak.glb"));
  });

  afterAll(async () => {
    await server.close();
    await previewServer.close();
    rmSync(symlinkRoot, { recursive: true, force: true });
  });

  it("serves the renderer shell with security headers", async () => {
    const response = await rawRequest(server.port, "/");
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(response.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    const html = response.body.toString("utf8");
    expect(html).toContain("/__sceneproof/runtime.js");
    expect(html).toContain('<div id="stage"></div>');
  });

  it("serves preview assets only when preview mode is enabled", async () => {
    const previewHome = await rawRequest(previewServer.port, "/");
    expect(previewHome.status).toBe(200);
    expect(previewHome.body.toString("utf8")).toContain("/__sceneproof/preview.js");
    expect((await rawRequest(previewServer.port, "/__sceneproof/preview.js")).status).toBe(200);
    expect((await rawRequest(server.port, "/__sceneproof/preview.js")).status).toBe(404);
  });

  it("serves runtime, font, and scene JSON with the right content types", async () => {
    const runtime = await rawRequest(server.port, "/__sceneproof/runtime.js");
    expect(runtime.status).toBe(200);
    expect(runtime.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(runtime.body.length).toBeGreaterThan(10_000);

    const font = await rawRequest(server.port, "/__sceneproof/inter.woff2");
    expect(font.status).toBe(200);
    expect(font.headers["content-type"]).toBe("font/woff2");
    expect(font.body.subarray(0, 4).toString("ascii")).toBe("wOF2");

    const sceneResponse = await rawRequest(server.port, "/__sceneproof/scene.json");
    expect(sceneResponse.status).toBe(200);
    expect(sceneResponse.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(JSON.parse(sceneResponse.body.toString("utf8")).meta.title).toContain("AURA One");
  });

  it("supports HEAD requests without a body", async () => {
    const response = await rawRequest(server.port, "/__sceneproof/scene.json", "HEAD");
    expect(response.status).toBe(200);
    expect(response.body.length).toBe(0);
    expect(Number(response.headers["content-length"])).toBeGreaterThan(100);
  });

  it("rejects unsupported methods", async () => {
    const response = await rawRequest(server.port, "/", "POST");
    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe("GET, HEAD");
  });

  it("serves model assets inside the scene directory", async () => {
    const response = await rawRequest(server.port, "/assets/cube.glb");
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("model/gltf-binary");
    expect(response.body.equals(readFileSync(path.join(fixtures, "cube.glb")))).toBe(true);
  });

  it("blocks path traversal and symlink escapes for assets", async () => {
    expect((await rawRequest(server.port, "/assets/../package.json")).status).toBe(404);
    expect((await rawRequest(server.port, "/assets/%2e%2e/package.json")).status).toBe(404);
    expect((await rawRequest(server.port, "/assets/..%2fpackage.json")).status).toBe(404);
    expect((await rawRequest(server.port, "/nope")).status).toBe(404);

    const linked = await startSceneServer({ scene, sceneDir: symlinkRoot });
    try {
      expect((await rawRequest(linked.port, "/assets/leak.glb")).status).toBe(404);
    } finally {
      await linked.close();
    }
  });

  it("returns 404 for assets when no scene directory is configured", async () => {
    const bare = await startSceneServer({ scene });
    try {
      expect((await rawRequest(bare.port, "/assets/cube.glb")).status).toBe(404);
    } finally {
      await bare.close();
    }
  });
});
