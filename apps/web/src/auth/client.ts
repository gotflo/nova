import {
  commandStatus,
  identifier,
  itemSchema,
  periodSchema,
  replySchema,
  spaceSchema,
  type Item,
  type Model,
  type Manual,
  type Reply,
} from "@nova/contracts";
export type { Space, Period, Item, Model, Manual, Reply } from "@nova/contracts";

// Le binaire public ne connaît que sa fonction Edge. Pas d'URL de repli.
const mode = process.env.NEXT_PUBLIC_NOVA_MODE;
export const accessMode = mode === "private" || mode === "public" ? mode : "disabled";
export const captchaKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const publicDemo = accessMode === "public";
const base = publicDemo ? process.env.NEXT_PUBLIC_NOVA_EDGE : "";
// Uniquement le jeton anonyme de cette page. Aucune persistance côté navigateur.
let demoToken: string | undefined;
const reasons: Record<number, string> = {
  401: "Ta session a expiré. Reconnecte-toi.",
  409: "Cette opération a expiré ou l'élément a changé entre-temps. Vérifie la liste.",
  429: "Limite de cinq commandes par minute. Réessaie dans un instant ou utilise le formulaire.",
  503: "Service indisponible. Vérifie Ollama ou utilise le formulaire.",
  504: "Ollama n'a pas répondu en 15 secondes. Utilise le formulaire ou réessaie.",
};
// Une fiche n'a pas besoin du modèle, et c'est déjà le formulaire.
const formReasons: Record<number, string> = {
  ...reasons,
  503: "Service indisponible. Ta saisie est gardée, réessaie dans un instant.",
  504: "Le serveur n'a pas répondu. Ta saisie est gardée, réessaie dans un instant.",
};
export class ApiError extends Error {
  constructor(
    readonly status: number,
    path = "",
  ) {
    const known = path === "records" ? formReasons : reasons;
    super(known[status] ?? "Opération refusée. Vérifie ta demande.");
  }
}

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
    signal: AbortSignal.timeout(path === "model" ? 65000 : path === "commands" ? 18000 : 15000),
  }).catch(() => {
    // Le navigateur dit « Failed to fetch », en anglais et sans rien expliquer.
    throw new Error("NOVA est injoignable. Vérifie ta connexion et réessaie.");
  });
  if (response.status === 401) {
    demoToken = undefined;
    return null;
  }
  if (!response.ok) throw new ApiError(response.status, path);
  return response.json();
}

export async function getSpace() {
  if (accessMode === "disabled" || (publicDemo && !demoToken)) return null;
  if (!publicDemo) await recover();
  const value = await call("space");
  if (!value) return null;
  const data = spaceSchema.parse(value);
  if (data.profile.is_demo !== publicDemo) throw new Error("Espace incorrect.");
  return data;
}

/** Agenda et dépenses d'une période, borne de fin exclue. */
export async function getPeriod(from: string, until: string) {
  const value = accessMode === "private" && (await call(`period/${from}/${until}`));
  if (!value) throw new ApiError(401);
  return periodSchema.parse(value);
}

/** La version actuelle d'une ligne, ou rien si elle a été supprimée. */
export async function getItem(kind: Item["kind"], id: string) {
  try {
    const value = accessMode === "private" && (await call(`items/${kind}/${id}`));
    if (!value) throw new ApiError(401);
    return itemSchema.parse(value);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return;
    throw error;
  }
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
  if (!publicDemo) remember(null);
}

// Si une réponse se perd (réseau ou actualisation), le seul état conservé
// dans cet onglet est un identifiant. La vérification ne répète jamais le POST.
const pendingKey = "nova-command-id";
let inFlight: string | null = null;
function remember(id: string | null) {
  inFlight = id;
  try {
    if (id) sessionStorage.setItem(pendingKey, id);
    else sessionStorage.removeItem(pendingKey);
  } catch {
    /* Stockage désactivé. La reprise en mémoire reste disponible. */
  }
}
async function recover() {
  let id = inFlight;
  try {
    id ??= sessionStorage.getItem(pendingKey);
  } catch {
    /* Facultatif. */
  }
  if (!id || !identifier.safeParse(id).success) return;
  try {
    const raw = await call("commands/" + id);
    if (!raw) {
      remember(null);
      return;
    }
    const result = commandStatus.parse(raw);
    if (result.request_id !== id) throw new ApiError(409);
    if (result.status !== "pending") remember(null);
    return result;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    remember(null);
  }
}
async function submit(path: string, body: object, requestId?: string): Promise<Reply> {
  if (accessMode !== "private") throw new ApiError(403);
  if (requestId) {
    if ((await recover())?.status === "pending")
      throw new Error(
        "Une demande est encore en cours. Vérifie la liste, puis réessaie dans un instant.",
      );
    remember(requestId);
  }
  try {
    const value = await call(path, body);
    if (!value) throw new ApiError(401);
    const reply = replySchema.parse(value);
    if (requestId) remember(null);
    return reply;
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      if (requestId) remember(null);
      throw error;
    }
    if (requestId) {
      const result = await recover().catch(() => undefined);
      if (result?.status === "completed")
        return {
          decision: "executer",
          message: "Commande déjà traitée. Vérifie la liste.",
          target: result.target,
        };
    }
    throw error instanceof ApiError
      ? error
      : new Error("Réponse perdue. Vérifie la liste avant de réessayer.");
  }
}
/** Le même `request_id` renvoyé deux fois n'écrit qu'une seule fois. */
export function manual(action: Manual, request_id: string = crypto.randomUUID()) {
  // Demander une suppression n'écrit rien : une réponse perdue ne bloque pas la suite.
  const writes = !action.name.startsWith("delete_");
  return submit("records", { request_id, action }, writes ? request_id : undefined);
}
export function sendCommand(text: string, model: Model) {
  const request_id = crypto.randomUUID();
  return submit("commands", { request_id, text, mode: "local", model }, request_id);
}
export function choose(id: string) {
  const request_id = crypto.randomUUID();
  return submit("choices", { request_id, id }, request_id);
}
export function confirm(token: string, accept: boolean) {
  return submit("confirmations", { token, accept });
}
export function undo(token: string) {
  const request_id = crypto.randomUUID();
  return submit("undo", { request_id, token }, request_id);
}
/** Charge le modèle à part, pour que la limite de 15 s ne compte que la compréhension. */
export async function prepareModel(model: Model) {
  if (accessMode !== "private" || !(await call("model", { model }))) throw new ApiError(401);
}
export async function resetContext() {
  if (accessMode !== "private" || !(await call("context", {}))) throw new ApiError(401);
  remember(null);
}
