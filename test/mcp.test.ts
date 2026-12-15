import { existsSync, rmSync, statSync } from "node:fs";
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
  it("lists the five tools and returns the schema", async () => {
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      "get_schema",
      "validate_scene",
      "check_scene",
      "render_still",
      "render_video",
    ]);

    const result = await client.callTool({ name: "get_schema", arguments: {} });
    const schema = JSON.parse(textOf(result)) as {
      $schema?: string;
      properties?: Record<string, unknown>;
    };
    expect(schema.$schema).toContain("2020-12");
    expect(schema.properties).toHaveProperty("entities");
    expect(schema.properties).toHaveProperty("tracks");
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
