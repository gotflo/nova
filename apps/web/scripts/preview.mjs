// Sert exclusivement l'export Next, avec les mêmes en-têtes que Cloudflare Pages.
import http from "node:http";
import { readFileSync } from "node:fs";
import https from "node:https";
import { staticHandler } from "./static.mjs";
const serve = staticHandler();
const tls = process.argv.includes("--https");
const host = process.env.NOVA_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT || (tls ? 3443 : 4173));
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
