import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { Readable } from "node:stream";
import {
  createApi,
  type Gateway,
  type LocalHandler,
} from "../../../supabase/functions/_shared/api.ts";

/** Un seul hôte local pour la PWA et l'API, aucun port PostgreSQL exposé. */
export function privateServer(
  gateway: Gateway,
  serveStatic?: (req: IncomingMessage, res: ServerResponse) => void,
  local?: LocalHandler,
) {
  let handle: ReturnType<typeof createApi>;
  let recent: number[] = [];
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const addr = server.address();
    if (
      !addr ||
      typeof addr === "string" ||
      req.headers.host !== "127.0.0.1:" + addr.port
    )
      return res.writeHead(403).end();
    const path = req.url ?? "/";
    if (!path.startsWith("/api/")) {
      if (serveStatic) return serveStatic(req, res);
      return res.writeHead(404).end();
    }
    const origin = "http://127.0.0.1:" + addr.port;
    handle ??= createApi({ gateway, publicDemo: false, origin, local });
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(key, value);
      }
      if (
        req.method === "POST" &&
        new URL(origin + path).pathname === "/api/v1/auth/login" &&
        headers.get("origin") === origin
      ) {
        recent = recent.filter((t) => t > Date.now() - 60_000);
        if (recent.length >= 30)
          return res.writeHead(429, { "Retry-After": "60" }).end();
        recent.push(Date.now());
      }
      const init: RequestInit & { duplex?: "half" } = {
        method: req.method,
        headers,
      };
      if (req.method === "POST") {
        init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
        init.duplex = "half";
      }
      const result = await handle(new Request(origin + path, init));
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(new Uint8Array(await result.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    }
  });
  server.requestTimeout = 15_000;
  return server;
}
