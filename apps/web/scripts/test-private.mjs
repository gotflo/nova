import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
if (!existsSync("out-private/espace/index.html"))
  throw new Error("Exécute pnpm build:private avant la recette.");
const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const run = spawnSync(process.execPath, [cli, "test", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: {
    ...process.env,
    NOVA_RUN_PRIVATE: "1",
    NOVA_SUPABASE_URL: "",
    NOVA_PUBLISHABLE_KEY: "",
    NOVA_TEST_PASSWORD_A: randomBytes(32).toString("base64url"),
    NOVA_TEST_PASSWORD_B: randomBytes(32).toString("base64url"),
  },
});
process.exitCode = run.status ?? 1;
