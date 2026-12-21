import {
  credentials,
  demoChallenge,
  identifier,
  navigation,
  previewRequest,
  sampleTarget,
  spaceSchema,
} from "../../../packages/contracts/src/index.ts";

export type Token = { token: string; expiresIn: number };
export type PreviewParams = {
  p_request_id: string;
  p_signature: string;
  p_target: string;
};
export interface Gateway {
  login(email: string, password: string): Promise<Token | null>;
  anonymous(captchaToken: string): Promise<Token | null>;
  verify(token: string): Promise<{ id: string; isDemo: boolean } | null>;
  logout(token: string): Promise<void>;
  space(token: string): Promise<unknown>;
  preview(token: string, params: PreviewParams): Promise<unknown>;
  command(token: string, id: string): Promise<unknown>;
  local?(token:string, operation:string, payload:object):Promise<unknown>;
  period?(token: string, from: string, until: string): Promise<unknown>;
  item?(token: string, kind: string, id: string): Promise<unknown>;
}

export interface LocalHandler {
  close(token:string):void;
  handle(token:string,userId:string,path:string,body?:unknown):Promise<unknown>;
}
type Settings = { publicDemo: boolean; origin: string; gateway: Gateway; local?:LocalHandler };
const limit = 16384;
// Une note peut compter 20 000 caractères, jusqu'à six octets chacun en JSON.
const noteLimit = 131072;

async function read(req: Request, limit: number) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw { status: 415 };
  if (Number(req.headers.get("content-length")) > limit) throw { status: 413 };
  const reader = req.body?.getReader();
  if (!reader) throw { status: 400 };
  const bytes = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > limit) {
      await reader.cancel();
      throw { status: 413 };
    }
    bytes.set(value, size);
    size += value.length;
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)),
    );
  } catch {
    throw { status: 400 };
  }
}

async function digest(input: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function tokenOf(req: Request, demo: boolean) {
  const header = req.headers.get(demo ? "authorization" : "cookie") ?? "";
  const match = demo
    ? /^Bearer ([\w.-]+)$/i.exec(header)
    : /(?:^|;\s*)nova_session=([\w.-]+)(?:;|$)/.exec(header);
  return match?.[1];
}

function failure(error: unknown) {
  const status =
    typeof error === "object" && error && "status" in error
      ? error.status
      : 503;
  switch (status) {
    case 400:
    case 401:
    case 403:
    case 404:
    case 409:
    case 413:
    case 415:
    case 422:
    case 504:
    case 429:
      return status;
    default:
      return 503;
  }
}

/** Authentification partagée. Seul le serveur privé injecte le parcours local. */
export function createApi({ publicDemo, origin, gateway,local }: Settings) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw new Error("Origine de NOVA invalide");
  const cookieSuffix =
    "; Path=/api/v1; HttpOnly; SameSite=Strict" +
    (url.protocol === "https:" ? "; Secure" : "");
  return async (req: Request): Promise<Response> => {
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      "Content-Type": "application/json; charset=utf-8",
    });
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });
    const fail = (status: number, code?: string) =>
      json(
        {
          error:
            code ??
            (
              { 401: "session", 429: "quota", 503: "unavailable" } as Record<
                number,
                string
              >
            )[status] ??
            "refused",
        },
        status,
      );
    const requestOrigin = req.headers.get("origin");
    const sameSiteRead =
      !publicDemo &&
      req.method === "GET" &&
      requestOrigin === null &&
      req.headers.get("sec-fetch-site") === "same-origin" &&
      req.headers.get("x-nova-client") === "pwa";
    if (requestOrigin !== origin && !sameSiteRead) return fail(403);
    if (publicDemo) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set(
        "Access-Control-Allow-Headers",
        "authorization, content-type, x-nova-client",
      );
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    }
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    const address = new URL(req.url);
    if (address.search) return fail(400);
    // Le runtime Supabase peut inclure le nom de la fonction dans le chemin.
    const path = publicDemo
      ? address.pathname.replace(/^\/(?:functions\/v1\/)?nova(?=\/)/, "")
      : address.pathname;
    const post = req.method === "POST";
    try {
      if (
        post &&
        (path === "/api/v1/auth/login" || path === "/api/v1/auth/demo")
      ) {
        if (publicDemo !== path.endsWith("/demo")) return fail(403);
        const body = await read(req, limit);
        let session: Token | null;
        if (publicDemo) {
          const check = demoChallenge.safeParse(body);
          if (!check.success) return fail(400);
          session = await gateway.anonymous(check.data.captchaToken);
        } else {
          const check = credentials.safeParse(body);
          if (!check.success) return fail(400);
          session = await gateway.login(check.data.email, check.data.password);
        }
        if (!session) return fail(401);
        const uid = await gateway.verify(session.token);
        if (!uid || uid.isDemo !== publicDemo) return fail(401);
        const ttl = Math.min(Math.floor(session.expiresIn), 3600);
        if (!(ttl > 0)) return fail(401);
        if (publicDemo) return json({ token: session.token, expiresIn: ttl });
        headers.set(
          "Set-Cookie",
          "nova_session=" + session.token + "; Max-Age=" + ttl + cookieSuffix,
        );
        return json({ expiresIn: ttl });
      }
      const token = tokenOf(req, publicDemo);
      if (post && path === "/api/v1/auth/logout") {
        if (!publicDemo)
          headers.set("Set-Cookie", "nova_session=; Max-Age=0" + cookieSuffix);
        if (token) {
          if(!publicDemo) local?.close(token);
          await gateway.logout(token);
        }
        return json({ closed: true });
      }
      if (!token) return fail(401);
      const user = await gateway.verify(token);
      if (!user || user.isDemo !== publicDemo) return fail(401);
      if (req.method === "GET" && path === "/api/v1/space") {
        const value = await gateway.space(token);
        if (value == null) return fail(401);
        const data = spaceSchema.safeParse(value);
        if (
          !data.success ||
          data.data.profile.user_id !== user.id ||
          data.data.profile.is_demo !== publicDemo
        )
          return fail(503);
        return json(data.data);
      }
      if (!publicDemo && local) {
        if(post && /^\/api\/v1\/(commands|records|confirmations|choices|undo|context|model)$/.test(path))
          return json(await local.handle(token,user.id,path.slice(8),await read(req, path.endsWith("/records") ? noteLimit : limit)));
        if(req.method==="GET"&&(/^\/api\/v1\/(commands|items)\//.test(path)||/^\/api\/v1\/period(\/\d{4}-\d\d-\d\d){2}$/.test(path)))
          return json(await local.handle(token,user.id,path.slice(8)));
        return fail(404);
      }
      if (post && path === "/api/v1/commands") {
        const parsed = previewRequest.safeParse(await read(req, limit));
        if (!parsed.success) return fail(400);
        const { request_id, mode, consent, text } = parsed.data;
        if (
          (publicDemo && (mode !== "open_source" || consent !== true)) ||
          (!publicDemo && mode !== "local")
        )
          return fail(403);
        const target = sampleTarget(text);
        if (!target) return fail(422, "outside_preview");
        const result = await gateway.preview(token, {
          p_request_id: request_id,
          p_signature: await digest(JSON.stringify([mode, target])),
          p_target: target,
        });
        if (result && typeof result === "object" && "status" in result) {
          switch (result.status) {
            case "rate_limited":
            case "quota_exceeded":
              return fail(429);
            case "conflict":
              return fail(409);
            case "unauthorized":
              return fail(401);
            case "invalid":
              return fail(400);
          }
        }
        const verified = navigation.safeParse(result);
        if (
          !verified.success ||
          verified.data.request_id !== request_id ||
          verified.data.target !== target
        )
          return fail(503);
        return json({ ...verified.data, simulated: true });
      }
      if (req.method === "GET" && path.startsWith("/api/v1/commands/")) {
        const id = identifier.safeParse(path.slice("/api/v1/commands/".length));
        if (!id.success) return fail(400);
        const data = await gateway.command(token, id.data);
        if (!data) return fail(404);
        const verified = navigation.safeParse(data);
        if (!verified.success || verified.data.request_id !== id.data)
          return fail(503);
        return json({ ...verified.data, simulated: true });
      }
      return fail(404);
    } catch (error) {
      return fail(failure(error));
    }
  };
}
