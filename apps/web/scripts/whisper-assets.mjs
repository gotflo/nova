import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Le module ESM autonome et son runtime doivent venir de la même distribution.
// Évite un CDN à l'exécution et laisse les dépendances Node hors du worker.
const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("@huggingface/transformers"));
const publicDir = fileURLToPath(new URL("../public/whisper/", import.meta.url));
await mkdir(publicDir, { recursive: true });
for (const name of [
  "transformers.min.js",
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
]) {
  await copyFile(join(dist, name), join(publicDir, name));
}
