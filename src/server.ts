import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { fontPath, runtimeBundlePath } from "./paths.js";
import { PREVIEW_HTML, PREVIEW_JS } from "./preview.js";
import type { Scene } from "./schema.js";

export interface SceneServerOptions {
  scene: Scene;
  sceneDir?: string;
  preview?: boolean;
  port?: number;
  host?: string;
}

export interface SceneServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const MIME_TYPES: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ktx2": "image/ktx2",
  ".hdr": "application/octet-stream",
  ".exr": "application/octet-stream",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".txt": "text/plain; charset=utf-8",
};

function rendererHtml(title: string): string {
  const escaped = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escaped}</title>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}
#stage{position:relative;width:100%;height:100%;overflow:hidden}
</style>
</head>
<body><div id="stage"></div><script src="/__sceneproof/runtime.js"></script></body>
</html>
`;
}

function commonHeaders(contentType: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    ...extra,
  };
}

function sendText(
  res: ServerResponse,
  status: number,
  body: string,
  contentType: string,
  headOnly: boolean,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, commonHeaders(contentType, { "Content-Length": String(Buffer.byteLength(body)), ...extra }));
  if (headOnly) {
    res.end();
  } else {
    res.end(body);
  }
}

function sendFile(
  res: ServerResponse,
  filePath: string,
  contentType: string,
  headOnly: boolean,
  extra: Record<string, string> = {},
): void {
  const info = statSync(filePath);
  res.writeHead(200, commonHeaders(contentType, { "Content-Length": String(info.size), ...extra }));
  if (headOnly) {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

export function resolveAssetFile(sceneDir: string, rawPath: string): string | undefined {
  if (!rawPath.startsWith("/assets/")) return undefined;
  const suffix = rawPath.slice("/assets/".length);
  if (suffix.length === 0) return undefined;
  const root = path.resolve(sceneDir);
  const segments: string[] = [];
  for (const raw of suffix.split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return undefined;
    }
    if (
      segment.length === 0 ||
      segment === "." ||
      segment === ".." ||
      segment.includes("/") ||
      segment.includes("\\") ||
      segment.includes("\0")
    ) {
      return undefined;
    }
    segments.push(segment);
  }
  const resolved = path.resolve(root, ...segments);
  if (!resolved.startsWith(`${root}${path.sep}`)) return undefined;
  if (!existsSync(resolved) || !statSync(resolved).isFile()) return undefined;
  let realFile: string;
  try {
    const realRoot = realpathSync(root);
    realFile = realpathSync(resolved);
    if (!realFile.startsWith(`${realRoot}${path.sep}`)) return undefined;
  } catch {
    return undefined;
  }
  return realFile;
}

export async function startSceneServer(options: SceneServerOptions): Promise<SceneServer> {
  const host = options.host ?? "127.0.0.1";
  const sceneDir = options.sceneDir ? path.resolve(options.sceneDir) : undefined;
  const sceneJson = JSON.stringify(options.scene);
  const runtimeFile = runtimeBundlePath();
  const fontFile = fontPath();
  if (!existsSync(runtimeFile)) {
    throw new Error(`Runtime bundle not found at ${runtimeFile}. Run "npm run build" first.`);
  }
  if (!existsSync(fontFile)) {
    throw new Error(`Inter font file not found at ${fontFile}`);
  }
  const title = options.scene.meta.title ? `${options.scene.meta.title} · SceneProof` : "SceneProof";

  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      sendText(res, 405, "Method Not Allowed", "text/plain; charset=utf-8", method === "HEAD", {
        Allow: "GET, HEAD",
      });
      return;
    }
    const headOnly = method === "HEAD";
    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", `http://${host}`).pathname;
    } catch {
      sendText(res, 400, "Bad Request", "text/plain; charset=utf-8", headOnly);
      return;
    }

    if (pathname === "/") {
      if (options.preview) {
        sendText(res, 200, PREVIEW_HTML, "text/html; charset=utf-8", headOnly, {
          "Content-Security-Policy": CSP,
        });
      } else {
        sendText(res, 200, rendererHtml(title), "text/html; charset=utf-8", headOnly, {
          "Content-Security-Policy": CSP,
        });
      }
      return;
    }
    if (pathname === "/favicon.ico") {
      res.writeHead(204, commonHeaders("image/x-icon"));
      res.end();
      return;
    }
    if (pathname === "/__sceneproof/runtime.js") {
      sendFile(res, runtimeFile, "text/javascript; charset=utf-8", headOnly);
      return;
    }
    if (pathname === "/__sceneproof/inter.woff2") {
      sendFile(res, fontFile, "font/woff2", headOnly);
      return;
    }
    if (pathname === "/__sceneproof/scene.json") {
      sendText(res, 200, sceneJson, "application/json; charset=utf-8", headOnly);
      return;
    }
    if (pathname === "/__sceneproof/preview.js" && options.preview) {
      sendText(res, 200, PREVIEW_JS, "text/javascript; charset=utf-8", headOnly);
      return;
    }
    if (pathname.startsWith("/assets/")) {
      if (!sceneDir) {
        sendText(res, 404, "Not Found", "text/plain; charset=utf-8", headOnly);
        return;
      }
      const file = resolveAssetFile(sceneDir, pathname);
      if (!file) {
        sendText(res, 404, "Asset Not Found", "text/plain; charset=utf-8", headOnly);
        return;
      }
      const mime = MIME_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      sendFile(res, file, mime, headOnly);
      return;
    }
    sendText(res, 404, "Not Found", "text/plain; charset=utf-8", headOnly);
  };

  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Could not determine preview server port");
  }
  const url = `http://${host}:${address.port}`;
  return {
    url,
    port: address.port,
    async close() {
      const done = new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      server.closeAllConnections();
      await done;
    },
  };
}
