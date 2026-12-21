import { createSupabase } from "../../../supabase/functions/_shared/supabase.ts";
import { staticHandler } from "../../web/scripts/static.mjs";
import { assistant } from "./assistant.ts";
import { fixtures, getAccounts } from "./fixture.ts";
import { ollama } from "./ollama.ts";
import { privateServer } from "./serve.ts";

const port = Number(process.env.NOVA_PORT || 4174);
const url = process.env.NOVA_SUPABASE_URL;
const key = process.env.NOVA_PUBLISHABLE_KEY;
if (Boolean(url) !== Boolean(key))
  throw new Error("Configuration Supabase incomplète.");
if (url && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))
  throw new Error("Le serveur privé exige un projet Supabase local.");
const test = process.env.NOVA_TEST_SERVER === "1";
if (
  test &&
  (url ||
    !process.env.NOVA_TEST_PASSWORD_A ||
    !process.env.NOVA_TEST_PASSWORD_B)
)
  throw new Error("Configuration de recette non isolée.");
const fixture = url
  ? undefined
  : test
    ? await fixtures({
        a: process.env.NOVA_TEST_PASSWORD_A!,
        b: process.env.NOVA_TEST_PASSWORD_B!,
      })
    : await fixtures(await getAccounts(), true);
const gateway = fixture?.gateway ?? createSupabase({ url: url!, key: key! });
// La recette du navigateur remplace le modèle par des plans fixes, jamais ailleurs.
const planner =
  test && process.env.NOVA_TEST_PLANNER === "1"
    ? (await import("../tests/planner.ts")).planner
    : ollama();
const server = privateServer(
  gateway,
  staticHandler("out-private"),
  assistant(gateway, planner),
);
server.listen(port, "127.0.0.1", () => {
  console.log("NOVA : http://127.0.0.1:" + port + "/espace/");
  console.log(
    fixture
      ? "Comptes de recette dans .local/comptes-recette.json"
      : "Supabase Auth privé",
  );
});
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    server.close(async () => {
      await fixture?.close();
    });
  });
