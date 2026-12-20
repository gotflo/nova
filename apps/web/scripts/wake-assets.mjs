// Modèle 18w de TensorFlow.js Speech Commands 0.5, servi depuis notre origine.
// https://github.com/tensorflow/tfjs-models/tree/master/speech-commands
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const source = "https://storage.googleapis.com/tfjs-models/tfjs/speech-commands/v0.5/browser_fft/18w/";
const destination = new URL("../public/wake/", import.meta.url);
const assets = {
  "metadata.json": "06f92997a0f6b3e5f11d70251222350f1e0f6717280f7edd151d4001482665ac",
  "model.json": "be053f904fe26d1fab2be824d943e936d9f04c9ea3d238d3c58fa2a6225b1ef7",
  "group1-shard1of2": "79b7ef9d7577b333ee39b0d6e8dfebdb03be559a645bc389307ef84da414a30b",
  "group1-shard2of2": "129b9a7d501f81e62710d494efcba67ed98b3f3032dd28d7fe20cbc8cd5bee1f",
};

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

await mkdir(destination, { recursive: true });
for (const [name, expected] of Object.entries(assets)) {
  const file = new URL(name, destination);
  const existing = await readFile(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing && sha256(existing) === expected) continue;
  const response = await fetch(source + name, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Modèle vocal indisponible (${response.status}) : ${name}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`Fichier vocal non conforme : ${name}`);
  await writeFile(file, bytes);
}
