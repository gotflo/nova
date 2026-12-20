import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";

const local = process.argv.includes("--private");
const mode = local ? "private" : (process.env.NEXT_PUBLIC_NOVA_MODE ?? "disabled");
if (!local && !["disabled", "public"].includes(mode))
  throw new Error("Utilise pnpm build:private pour le mode privé.");
let edge;
if (mode === "public") {
  const endpoint = process.env.NEXT_PUBLIC_NOVA_EDGE;
  if (
    !endpoint ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/nova$/.test(endpoint) ||
    !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  )
    throw new Error("URL Edge ou clé de site Turnstile absente ou invalide.");
  edge = new URL(endpoint);
} else {
  delete process.env.NEXT_PUBLIC_NOVA_EDGE;
  delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
}
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [next, "build", "--webpack"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_NOVA_MODE: mode },
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (edge) {
  const file = "out/_headers";
  const headers = readFileSync(file, "utf8")
    .replace(
      "script-src 'self'",
      "frame-src https://challenges.cloudflare.com; script-src 'self' https://challenges.cloudflare.com",
    )
    .replace(
      "connect-src 'self'",
      "connect-src 'self' " + edge.origin + " https://challenges.cloudflare.com",
    );
  writeFileSync(file, headers);
}

// D16. Vérifier l’export lui-même, sans inscrire les valeurs sensibles dans le rapport.
const directory = local ? "out-private" : "out";
const disallowed = [
  "a@example.test",
  "b@example.test",
  "comptes-recette.json",
  "Dossier Azur",
  "Repère A",
  "127.0.0.1:11434",
  "localhost:11434",
  "-----BEGIN PRIVATE KEY-----",
  ...["OPENAI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NOVA_PUBLISHABLE_KEY", "TURNSTILE_SECRET_KEY"]
    .map((name) => process.env[name])
    .filter((value) => value && value.length > 10),
];
let files = 0;
for (const name of readdirSync(directory, { recursive: true })) {
  const path = join(directory, name);
  const info = statSync(path);
  if (!info.isFile()) continue;
  if (info.size > 25 * 1024 * 1024 || /\.(wav|ogg|mp3|m4a|webm|gguf|key|pem|env)$/i.test(name))
    throw Error("Fichier incompatible avec le déploiement · " + name);
  if (/\.(html|js|txt|json|css|mjs|webmanifest)$/.test(name)) {
    const text = readFileSync(path, "utf8");
    if (disallowed.some((value) => text.includes(value)))
      throw Error("Valeur serveur ou de recette détectée · " + name);
  }
  files++;
}
console.log("Contrôle D16 · " + files + " fichiers contrôlés dans " + directory);
