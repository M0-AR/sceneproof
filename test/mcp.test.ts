import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { McpServer } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp.js";

const outputPath = path.join(process.cwd(), "test", "tmp", "mcp-still.png");
const scene = {
  canvas: { width: 64, height: 64 },
  fps: 10,
  duration: 0.2,
  materials: { body: { color: "#23d5ff" } },
  entities: [
    {
      type: "mesh",
      id: "box",
      geometry: { type: "box" },
      material: "body",
    },
  ],
};

let client: Client;
let server: McpServer;

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const block = result.content.find((item) => item.type === "text");
  if (!block || block.type !== "text") throw new Error("expected text content");
  return block.text;
}

beforeAll(async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  server = createMcpServer();
  await server.connect(serverTransport);
  client = new Client({ name: "sceneproof-test", version: "1.0.0" });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
  await server.close();
  rmSync(path.join(process.cwd(), "test", "tmp"), { recursive: true, force: true });
});

describe("MCP server", () => {
  it("lists all twelve tools and returns the schema", async () => {
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      "get_schema",
      "validate_scene",
      "check_scene",
      "verify_scene",
      "render_still",
      "render_video",
      "patch_scene",
      "fix_scene",
      "export_scene",
      "export_captions",
      "import_captions",
      "verify_artifact",
    ]);

    const result = await client.callTool({ name: "get_schema", arguments: {} });
    const schema = JSON.parse(textOf(result)) as {
      $schema?: string;
      properties?: Record<string, unknown>;
    };
    expect(schema.$schema).toContain("2020-12");
    expect(schema.properties).toHaveProperty("entities");
    expect(schema.properties).toHaveProperty("tracks");
    expect(schema.properties).toHaveProperty("captions");
    expect(schema.properties).toHaveProperty("exports");
  });

  it("checks scene visibility in a browser runtime", async () => {
    const result = await client.callTool({
      name: "check_scene",
      arguments: { scene, samplesPerSecond: 4 },
    });
    const body = JSON.parse(textOf(result)) as {
      ok: boolean;
      phase: string;
      samples: number;
      warnings: unknown[];
      summary: { entities: number };
      environment: { browser: string };
    };
    expect(body.ok).toBe(true);
    expect(body.phase).toBe("runtime");
    expect(body.samples).toBeGreaterThan(0);
    expect(Array.isArray(body.warnings)).toBe(true);
    expect(body.summary.entities).toBe(1);
    expect(body.environment.browser).toEqual(expect.any(String));
  });

  it("validates scenes and reports issues", async () => {
    const valid = await client.callTool({
      name: "validate_scene",
      arguments: { scene },
    });
    expect(JSON.parse(textOf(valid))).toMatchObject({ ok: true, issues: [] });

    const invalid = await client.callTool({
      name: "validate_scene",
      arguments: { scene: { ...scene, duration: -1 } },
    });
    const body = JSON.parse(textOf(invalid)) as { ok: boolean; issues: { path: string }[] };
    expect(body.ok).toBe(false);
    expect(body.issues.some((issue) => issue.path === "/duration")).toBe(true);
  });

  it("verifies scenes against expectations and reports failures", async () => {
    const pass = await client.callTool({
      name: "verify_scene",
      arguments: {
        scene,
        expectations: {
          version: 1,
          expectations: [
            { id: "box-visible", type: "visible", target: "box" },
            { id: "box-holds", type: "moves", target: "box", axis: "x", minDelta: 0 },
          ],
        },
      },
    });
    const passed = JSON.parse(textOf(pass)) as {
      ok: boolean;
      phase: string;
      passed: number;
      failed: number;
      samples: number;
      results: { id: string; ok: boolean; trace: unknown[] }[];
      summary: { entities: number };
      environment: Record<string, unknown>;
    };
    expect(passed.ok).toBe(true);
    expect(passed.phase).toBe("verify");
    expect(passed.passed).toBe(2);
    expect(passed.failed).toBe(0);
    expect(passed.samples).toBeGreaterThanOrEqual(2);
    expect(passed.results.map((item) => item.id)).toEqual(["box-visible", "box-holds"]);
    expect(passed.results.every((item) => item.trace.length > 0)).toBe(true);
    expect(passed.summary.entities).toBe(1);
    expect(passed.environment).toMatchObject({
      sceneproof: expect.any(String),
      browser: expect.any(String),
    });

    const fail = await client.callTool({
      name: "verify_scene",
      arguments: {
        scene,
        expectations: {
          version: 1,
          expectations: [{ id: "box-hidden", type: "hidden", target: "box" }],
        },
      },
    });
    const failed = JSON.parse(textOf(fail)) as {
      ok: boolean;
      phase: string;
      failed: number;
      results: { ok: boolean; hint?: string }[];
    };
    expect(failed.ok).toBe(false);
    expect(failed.phase).toBe("verify");
    expect(failed.failed).toBe(1);
    expect(failed.results[0]?.hint).toBeDefined();

    const invalid = await client.callTool({
      name: "verify_scene",
      arguments: {
        scene,
        expectations: {
          version: 1,
          expectations: [{ id: "ghost", type: "visible", target: "ghost" }],
        },
      },
    });
    const invalidBody = JSON.parse(textOf(invalid)) as {
      ok: boolean;
      phase: string;
      issues: { code: string; path?: string }[];
    };
    expect(invalidBody.ok).toBe(false);
    expect(invalidBody.phase).toBe("expectations");
    expect(invalidBody.issues[0]).toMatchObject({
      code: "expectation.target_unknown",
      path: "/expectations/0/target",
    });
  });

  it("patches scenes transactionally and writes only successful updates", async () => {
    const patchedPath = path.join(process.cwd(), "test", "tmp", "mcp-patched.json");
    const result = await client.callTool({
      name: "patch_scene",
      arguments: {
        scene,
        patch: [{ op: "replace", path: "/entities/0/id", value: "cube" }],
        output: "test/tmp/mcp-patched.json",
      },
    });
    const body = JSON.parse(textOf(result)) as {
      ok: boolean;
      rolledBack: boolean;
      appliedSteps: number;
      written: string;
      scene: { entities: { id: string }[] };
      transcriptSha256: string;
    };
    expect(body.ok).toBe(true);
    expect(body.rolledBack).toBe(false);
    expect(body.appliedSteps).toBe(1);
    expect(body.scene.entities[0]?.id).toBe("cube");
    expect(body.written).toBe(patchedPath);
    expect(body.transcriptSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(readFileSync(patchedPath, "utf8")).entities[0].id).toBe("cube");

    const badPath = path.join(process.cwd(), "test", "tmp", "mcp-bad-patch.json");
    const failed = await client.callTool({
      name: "patch_scene",
      arguments: {
        scene,
        patch: [{ op: "replace", path: "/duration", value: -1 }],
        output: "test/tmp/mcp-bad-patch.json",
      },
    });
    const failedBody = JSON.parse(textOf(failed)) as {
      ok: boolean;
      rolledBack: boolean;
      written: null;
      scene: unknown;
      issues: { code: string }[];
    };
    expect(failedBody.ok).toBe(false);
    expect(failedBody.rolledBack).toBe(true);
    expect(failedBody.written).toBeNull();
    expect(failedBody.scene).toEqual(scene);
    expect(failedBody.issues.some((issue) => issue.code.startsWith("schema."))).toBe(true);
    expect(existsSync(badPath)).toBe(false);
  });

  it("fixes scenes with structured suggested patches", async () => {
    const fixedPath = path.join(process.cwd(), "test", "tmp", "mcp-fixed.json");
    const broken = {
      canvas: { width: 16, height: 16 },
      duration: 2,
      exports: [{ id: "p", width: 63, height: 64 }],
      overlays: [{ id: "o", text: "Hi", core: true }],
    };
    const result = await client.callTool({
      name: "fix_scene",
      arguments: { scene: broken, output: "test/tmp/mcp-fixed.json" },
    });
    const body = JSON.parse(textOf(result)) as {
      ok: boolean;
      phase: string;
      sceneChanged: boolean;
      written: string;
      applied: { code: string }[];
      scene: { exports: { width: number }[]; overlays: Record<string, unknown>[] };
    };
    expect(body.ok).toBe(true);
    expect(body.phase).toBe("fix");
    expect(body.sceneChanged).toBe(true);
    expect(body.written).toBe(fixedPath);
    expect(body.scene.exports[0]?.width).toBe(62);
    expect(body.scene.overlays[0]).not.toHaveProperty("core");
    expect(body.applied.length).toBeGreaterThanOrEqual(2);
    expect(existsSync(fixedPath)).toBe(true);
  });

  it("exports captions and parses imported SRT/VTT content", async () => {
    const captionScene = {
      ...scene,
      duration: 2,
      captions: [{ id: "c1", start: 0, end: 1.5, text: "Hello world" }],
    };
    const exported = await client.callTool({
      name: "export_captions",
      arguments: { scene: captionScene, output: "test/tmp/mcp-captions.srt" },
    });
    const body = JSON.parse(textOf(exported)) as {
      ok: boolean;
      output: string;
      format: string;
      cues: number;
      content: string;
      sha256: string;
    };
    expect(body.ok).toBe(true);
    expect(body.format).toBe("srt");
    expect(body.cues).toBe(1);
    expect(body.content).toContain("00:00:00,000 --> 00:00:01,500");
    expect(body.content).toContain("Hello world");
    expect(body.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(body.output)).toBe(true);

    const imported = await client.callTool({
      name: "import_captions",
      arguments: { content: "WEBVTT\n\n00:00.000 --> 00:01.500\nHello world\n" },
    });
    const parsed = JSON.parse(textOf(imported)) as {
      ok: boolean;
      format: string;
      cues: number;
      captions: { start: number; end: number; text: string }[];
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.format).toBe("vtt");
    expect(parsed.cues).toBe(1);
    expect(parsed.captions[0]).toMatchObject({ start: 0, end: 1.5, text: "Hello world" });
  });

  it("exports scene presets with provenance manifests and verifies artifacts", async () => {
    const exportScene = {
      ...scene,
      duration: 2.4,
      overlays: [{ id: "label", text: "Hi", x: 0.5, y: 0.2, fontSize: 10 }],
      captions: [{ id: "c1", start: 0, end: 2, text: "Hello" }],
      exports: [{ id: "square", width: 64, height: 64 }],
    };
    const exported = await client.callTool({
      name: "export_scene",
      arguments: { scene: exportScene, outputDir: "test/tmp/mcp-export" },
    });
    const body = JSON.parse(textOf(exported)) as {
      ok: boolean;
      phase: string;
      manifest: string;
      presets: { id: string; output: string }[];
      captions: { srt: string; vtt: string };
      check: { ok: boolean; warnings: unknown[] };
    };
    expect(body.ok).toBe(true);
    expect(body.phase).toBe("export");
    expect(body.presets).toHaveLength(1);
    expect(body.presets[0]?.output).toBe(path.join(process.cwd(), "test", "tmp", "mcp-export", "square.png"));
    expect(existsSync(body.captions.srt)).toBe(true);
    expect(existsSync(body.captions.vtt)).toBe(true);
    expect(existsSync(body.manifest)).toBe(true);

    const manifest = JSON.parse(readFileSync(body.manifest, "utf8")) as {
      schemaVersion: number;
      kind: string;
      buildDefinition: {
        sceneSha256: string;
        assets: unknown[];
        exportPresets: { id: string; safeArea: unknown }[];
        options: { mode: string };
      };
      subjects: { name: string; file: string; sha256: string }[];
    };
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.kind).toBe("sceneproof.manifest");
    expect(manifest.buildDefinition.sceneSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.buildDefinition.assets).toEqual([]);
    expect(manifest.buildDefinition.options.mode).toBe("stills");
    expect(manifest.buildDefinition.exportPresets[0]).toMatchObject({ id: "square" });
    expect(manifest.buildDefinition.exportPresets[0]?.safeArea).toBeDefined();
    expect(manifest.subjects.map((subject) => subject.name)).toEqual(
      expect.arrayContaining(["square.still", "square.report", "captions.srt", "captions.vtt"]),
    );

    const verified = await client.callTool({
      name: "verify_artifact",
      arguments: { manifest: "test/tmp/mcp-export/export.manifest.json" },
    });
    const verifiedBody = JSON.parse(textOf(verified)) as {
      ok: boolean;
      phase: string;
      checkedSubjects: number;
      subjects: { name: string; ok: boolean }[];
    };
    expect(verifiedBody.ok).toBe(true);
    expect(verifiedBody.phase).toBe("verify-artifact");
    expect(verifiedBody.checkedSubjects).toBeGreaterThanOrEqual(4);
    expect(verifiedBody.subjects.every((subject) => subject.ok)).toBe(true);

    writeFileSync(body.presets[0]!.output, "tampered", "utf8");
    const tampered = await client.callTool({
      name: "verify_artifact",
      arguments: { manifest: "test/tmp/mcp-export/export.manifest.json" },
    });
    const tamperedBody = JSON.parse(textOf(tampered)) as {
      ok: boolean;
      subjects: { name: string; ok: boolean; reason?: string }[];
      issues: { code: string }[];
    };
    expect(tamperedBody.ok).toBe(false);
    expect(tamperedBody.subjects.find((subject) => subject.name === "square.still")).toMatchObject({
      ok: false,
      reason: "size_mismatch",
    });
    expect(tamperedBody.issues.some((issue) => issue.code === "artifact.subject_size_mismatch")).toBe(true);
  });

  it("renders a still and blocks output escapes", async () => {
    const escaped = await client.callTool({
      name: "render_still",
      arguments: { scene, output: "../escape.png", width: 32, height: 32 },
    });
    expect(escaped.isError).toBe(true);
    expect(textOf(escaped)).toContain("must stay inside");

    const result = await client.callTool({
      name: "render_still",
      arguments: { scene, output: "test/tmp/mcp-still.png", width: 32, height: 32 },
    });
    expect(result.isError).not.toBe(true);
    expect(result.content.some((item) => item.type === "image")).toBe(true);
    expect(existsSync(outputPath)).toBe(true);
    expect(statSync(outputPath).size).toBeGreaterThan(100);
  });
});
