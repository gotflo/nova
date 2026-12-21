import type { Gateway, PreviewParams, Token } from "./api.ts";

// Adaptateur sans état partagé entre les sessions. Node et Deno utilisent le même protocole.
type Options = { url: string; key: string; fetch?: typeof fetch };
type Identity = { id: string; isDemo: boolean };

export class SupabaseError extends Error {
  constructor(readonly status: 401 | 429 | 503) {
    super("Le service n'a pas pu traiter la demande.");
    this.name = "SupabaseError";
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Ce filtre exclut les clés privilégiées. Seuls Auth et PostgREST vérifient les signatures. */
function payload(token: string) {
  if (token.length > 16_384 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
    return null;
  try {
    const text = atob(
      token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"),
    );
    const value: unknown = JSON.parse(text);
    return record(value) ? value : null;
  } catch {
    return null;
  }
}

function userClaims(token: string) {
  const claims = payload(token);
  if (
    claims?.role !== "authenticated" ||
    typeof claims.sub !== "string" ||
    !uuid.test(claims.sub) ||
    typeof claims.session_id !== "string" ||
    !uuid.test(claims.session_id) ||
    typeof claims.is_anonymous !== "boolean"
  )
    return null;
  return { id: claims.sub, isDemo: claims.is_anonymous };
}

function identity(token: string, user: unknown): Identity | null {
  const claims = userClaims(token);
  if (
    !claims ||
    !record(user) ||
    user.role !== "authenticated" ||
    user.id !== claims.id ||
    user.is_anonymous !== claims.isDemo
  )
    return null;
  return claims;
}

function projectOrigin(url: string, key: string) {
  const invalid = new Error("Configuration Supabase invalide.");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw invalid;
  }
  const local =
    ["localhost", "127.0.0.1", "[::1]", "kong"].includes(parsed.hostname) ||
    /^supabase_kong_[a-z0-9_-]+$/.test(parsed.hostname);
  if (
    (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== "/" ||
    (!/^sb_publishable_[\w-]+$/.test(key) && payload(key)?.role !== "anon")
  )
    throw invalid;
  return parsed.origin;
}

export function createSupabase({
  url,
  key,
  fetch: send = globalThis.fetch,
}: Options): Gateway {
  const origin = projectOrigin(url, key);

  async function request(
    path: string,
    token?: string,
    body?: object,
  ): Promise<unknown> {
    if (token !== undefined && !userClaims(token)) throw new SupabaseError(401);
    const headers = new Headers({
      apikey: key,
      Accept: "application/json",
      "Cache-Control": "no-store",
    });
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body) headers.set("Content-Type", "application/json");
    try {
      const response = await send(origin + path, {
        method: body ? "POST" : "GET",
        headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429) throw new SupabaseError(429);
        if (
          path.startsWith("/auth/") &&
          [400, 401, 403, 422].includes(response.status)
        )
          return null;
        if (response.status === 401 || response.status === 403)
          throw new SupabaseError(401);
        throw new SupabaseError(503);
      }
      if (response.status === 204) return null;
      return await response.json();
    } catch (error) {
      // Ne jamais propager les URL, corps ou erreurs du fournisseur.
      if (error instanceof SupabaseError) throw error;
      throw new SupabaseError(503);
    }
  }

  async function grant(
    path: string,
    body: object,
    demo: boolean,
  ): Promise<Token | null> {
    const data = await request(path, undefined, body);
    if (
      !record(data) ||
      typeof data.access_token !== "string" ||
      typeof data.expires_in !== "number" ||
      !Number.isSafeInteger(data.expires_in) ||
      data.expires_in <= 0 ||
      identity(data.access_token, data.user)?.isDemo !== demo
    )
      return null;
    // Une nouvelle connexion est nécessaire après expiration. Aucun refresh_token conservé.
    return { token: data.access_token, expiresIn: data.expires_in };
  }

  return {
    async login(email: string, password: string) {
      if (!email.trim() || !password) return null;
      return grant(
        "/auth/v1/token?grant_type=password",
        { email, password },
        false,
      );
    },
    async anonymous(captchaToken: string) {
      // Turnstile est configuré et vérifié dans Supabase Auth, sans clé serveur ici.
      if (!captchaToken.trim() || captchaToken.length > 2048) return null;
      return grant(
        "/auth/v1/signup",
        {
          data: {},
          gotrue_meta_security: { captcha_token: captchaToken },
        },
        true,
      );
    },
    async verify(token: string) {
      if (!userClaims(token)) return null;
      return identity(token, await request("/auth/v1/user", token));
    },
    async logout(token: string) {
      if (userClaims(token))
        await request("/auth/v1/logout?scope=local", token, {});
    },
    space(token: string) {
      return request("/rest/v1/rpc/nova_space", token, {});
    },
    preview(
      token: string,
      { p_request_id, p_signature, p_target }: PreviewParams,
    ) {
      return request("/rest/v1/rpc/nova_preview", token, {
        p_request_id,
        p_signature,
        p_target,
      });
    },
    command(token: string, id: string) {
      return request("/rest/v1/rpc/nova_command", token, { p_request_id: id });
    },
    local(token, operation, payload) {
      return request("/rest/v1/rpc/nova_local",token,{ p_op:operation,p_payload:payload });
    },
    period(token, from, until) {
      return request("/rest/v1/rpc/nova_period", token, {
        p_from: from,
        p_until: until,
      });
    },
    item(token, kind, id) {
      return request("/rest/v1/rpc/nova_item", token, { p_kind: kind, p_id: id });
    },
  };
}
