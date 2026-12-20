import { spaceSchema } from "@nova/contracts";
export type { Space } from "@nova/contracts";

// Le binaire public ne connaît que sa fonction Edge. Pas d'URL de repli.
const mode = process.env.NEXT_PUBLIC_NOVA_MODE;
export const accessMode = mode === "private" || mode === "public" ? mode : "disabled";
export const captchaKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const publicDemo = accessMode === "public";
const base = publicDemo ? process.env.NEXT_PUBLIC_NOVA_EDGE : "";
// Uniquement le jeton anonyme de cette page. Aucune persistance côté navigateur.
let demoToken: string | undefined;

async function call(path: string, body?: object) {
  if (accessMode === "disabled" || (publicDemo && !base)) throw new Error("Espace indisponible");
  const headers = new Headers({ "X-Nova-Client": "pwa" });
  if (body) headers.set("Content-Type", "application/json");
  if (publicDemo && demoToken) headers.set("Authorization", "Bearer " + demoToken);
  const response = await fetch(base + "/api/v1/" + path, {
    headers,
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    credentials: publicDemo ? "omit" : "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) {
    demoToken = undefined;
    return null;
  }
  if (!response.ok) throw new Error("Opération indisponible");
  return response.json();
}

export async function getSpace() {
  if (accessMode === "disabled" || (publicDemo && !demoToken)) return null;
  const value = await call("space");
  if (!value) return null;
  const data = spaceSchema.parse(value);
  if (data.profile.is_demo !== publicDemo) throw new Error("Espace incorrect.");
  return data;
}

async function confirmed() {
  const space = await getSpace();
  if (!space) throw new Error("Accès refusé");
  return space;
}
export async function login(email: string, password: string) {
  if (accessMode !== "private" || !(await call("auth/login", { email, password })))
    throw new Error("Accès refusé");
  return confirmed();
}
export async function startDemo(captchaToken: string) {
  if (!publicDemo || !captchaKey || !captchaToken) throw new Error("Vérification requise");
  const granted = await call("auth/demo", { captchaToken });
  if (!granted || typeof granted.token !== "string") throw new Error("Accès refusé");
  demoToken = granted.token;
  return confirmed();
}
export async function logout() {
  if (!publicDemo || demoToken) await call("auth/logout", {});
  demoToken = undefined;
}
