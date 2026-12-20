import { createApi } from "../_shared/api.ts";
import { createSupabase } from "../_shared/supabase.ts";

function required(key: string) {
  const value = Deno.env.get(key);
  if (!value) throw new Error("Configuration NOVA manquante · " + key);
  return value;
}

const gateway = createSupabase({
  url: required("SUPABASE_URL"),
  key: Deno.env.get("NOVA_PUBLISHABLE_KEY") || required("SUPABASE_ANON_KEY"),
});

Deno.serve(
  createApi({ publicDemo: true, origin: required("NOVA_WEB_ORIGIN"), gateway }),
);
