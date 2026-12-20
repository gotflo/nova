// Sert exclusivement l'export Next, avec les mêmes en-têtes que Cloudflare Pages.
import http from "node:http";
import https from "node:https";
import { existsSync, readFileSync, statSync, createReadStream } from "node:fs";
import { join, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../out/", import.meta.url));
const tls = process.argv.includes("--https");
const host = process.env.NOVA_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT || (tls ? 3443 : 4173));
const types = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
};
const headers = readFileSync(join(root, "_headers"), "utf8").split(/\r?\n/);
function serve(req, res) {
  if (!["HEAD", "GET"].includes(req.method)) return res.writeHead(405).end();
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return res.writeHead(400).end();
  }
  const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
  if (
    !file.startsWith(resolve(root) + sep) ||
    /[\0\\:]/.test(path) ||
    !existsSync(file) ||
    !statSync(file).isFile()
  )
    return res.writeHead(404).end();
  let match = false;
  for (const line of headers) {
    if (line.startsWith("/")) match = line === "/*" || line === path;
    if (match && line.startsWith("  ")) {
      const colon = line.indexOf(":");
      res.setHeader(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
  res.setHeader("Content-Length", statSync(file).size);
  if (req.method === "HEAD") return res.end();
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}
const server = tls
  ? https.createServer(
      {
        key: readFileSync(process.env.NOVA_KEY ?? "../../.local/key.pem"),
        cert: readFileSync(process.env.NOVA_CERT ?? "../../.local/cert.pem"),
      },
      serve,
    )
  : http.createServer(serve);
server.listen(port, host, () => console.log(`NOVA  http${tls ? "s" : ""}://${host}:${port}`));
