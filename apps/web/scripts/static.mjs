import { existsSync, readFileSync, statSync, createReadStream } from "node:fs";
import { join, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

export function staticHandler(directory = "out") {
  const root = fileURLToPath(new URL("../" + directory + "/", import.meta.url));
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
    const file = resolve(
      root,
      "." +
        (path === "/espace" || path === "/espace/"
          ? "/espace/index.html"
          : path === "/"
            ? "/index.html"
            : path),
    );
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
  return serve;
}
