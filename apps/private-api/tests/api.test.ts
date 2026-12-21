import { test, before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import { fixtures } from "../src/fixture.ts";
import { privateServer } from "../src/serve.ts";
import {
  createApi,
  type Gateway,
} from "../../../supabase/functions/_shared/api.ts";

const values = { a: randomUUID(), b: randomUUID() };
let db: Awaited<ReturnType<typeof fixtures>>;
let server: ReturnType<typeof privateServer>;
let origin: string;
before(async () => {
  db = await fixtures(values);
  server = privateServer(db.gateway);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Serveur absent");
  origin = "http://127.0.0.1:" + addr.port;
});
after(async () => {
  server?.close();
  await db?.close();
});

async function request(
  path: string,
  cookie = "",
  body?: unknown,
  overrides: Record<string, string> = {},
) {
  const response = await fetch(origin + "/api/v1/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "content-type": "application/json",
      ...overrides,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
  return response;
}
async function login(name: "a" | "b") {
  const res = await request("auth/login", "", {
    email: name + "@example.test",
    password: values[name],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { expiresIn: 3600 });
  const cookie = res.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  return cookie.split(";")[0];
}

test("l'API privée refuse les origines tierces, le mode public et les identifiants invalides", async () => {
  assert.equal(
    (
      await request(
        "auth/login",
        "",
        { email: "a@example.test", password: values.a },
        { Origin: "https://autre.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await request("auth/demo", "", { captchaToken: "abc" })).status,
    403,
  );
  assert.equal(
    (
      await request("auth/login", "", {
        email: "a@example.test",
        password: "inconnu",
      })
    ).status,
    401,
  );
  assert.equal((await request("space")).status, 401);
  assert.equal((await request("space?owner_id=123")).status, 400);
});
test("R04 à R06 : deux comptes, aucun secret dans les données et révocation du cookie", async () => {
  const a = await login("a");
  const b = await login("b");
  const first = await (await request("space", a)).json();
  assert.equal(first.notes[0].title, "Repère A");
  assert.equal(first.tasks[0].title, "Dossier Azur");
  assert.equal(first.notes[0].owner_id, undefined);
  const second = await (await request("space", b)).json();
  assert.notEqual(first.profile.user_id, second.profile.user_id);
  assert.deepEqual(second.notes, []);
  assert.deepEqual(second.tasks, []);
  const response = await request("auth/logout", a, {});
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal((await request("space", a)).status, 401);
  assert.equal((await request("space", b)).status, 200);
});
test("le serveur rejette le son, les instructions libres et les données non autorisées", async () => {
  const a = await login("a");
  const base = {
    request_id: randomUUID(),
    text: "Ouvre mes notes",
    mode: "local",
  };
  for (const field of [
    { audio: "son" },
    { target: "notes" },
    { owner_id: randomUUID() },
    { text: "x".repeat(2001) },
    { text: " " },
    { url: "https://example.org" },
  ]) {
    assert.equal(
      (await request("commands", a, { ...base, ...field })).status,
      400,
    );
  }
  assert.equal(
    (await request("commands", a, base, { "content-type": "audio/wav" }))
      .status,
    415,
  );
  assert.equal(
    (await request("commands", a, { text: "a".repeat(17000) })).status,
    413,
  );
  assert.equal(
    (await request("commands", a, { ...base, mode: "cloud" })).status,
    403,
  );
  assert.equal(
    (await request("commands", a, { ...base, text: "Ajoute 50 $" })).status,
    422,
  );
  assert.equal((await request("commands/" + base.request_id, a)).status, 404);
});
test("R31 et R33 : le rejeu et les quotas sont contrôlés en transaction", async () => {
  const a = await login("a");
  const b = await login("b");
  const body = {
    request_id: randomUUID(),
    text: "Ouvre mes notes",
    mode: "local",
  };
  const cases = await Promise.all([
    request("commands", a, body),
    request("commands", a, body),
  ]);
  const responses = await Promise.all(cases.map((r) => r.json()));
  assert.deepEqual(responses.map((x) => x.replayed).sort(), [false, true]);
  const path = "commands/" + body.request_id;
  assert.equal((await request(path, b)).status, 404);
  assert.deepEqual(await (await request(path, a)).json(), {
    request_id: body.request_id,
    target: "notes",
    status: "completed",
    simulated: true,
  });
  assert.equal(
    (await request("commands", a, { ...body, text: "Ouvre mes tâches" }))
      .status,
    409,
  );
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await request("commands", a, { ...body, request_id: randomUUID() }))
        .status,
      200,
    );
  assert.equal(
    (await request("commands", a, { ...body, request_id: randomUUID() }))
      .status,
    429,
  );
  assert.equal((await request("commands", a, body)).status, 200);
});

function publicFixture() {
  const origin = "https://exemple.pages.dev";
  const id = randomUUID();
  let calls = 0;
  const api: Gateway = {
    async login() {
      throw Error("Interdit");
    },
    async anonymous(value) {
      return value === "captcha" ? { token: "demo", expiresIn: 3600 } : null;
    },
    async verify(t) {
      return t === "demo" ? { id, isDemo: true } : null;
    },
    async logout() {},
    async space() {
      return {
        profile: { user_id: id, theme: "system", is_demo: true },
        events: [],
        expenses: [],
        day: { date: "2026-12-20", total_cents: 0 },
        tasks: [],
        notes: [],
      };
    },
    async preview(params, body) {
      calls++;
      return {
        status: "completed",
        request_id: body.p_request_id,
        target: body.p_target,
      };
    },
    async command() {
      return null;
    },
  };
  const send = createApi({ origin, publicDemo: true, gateway: api });
  const call = (
    path: string,
    body?: unknown,
    bearer = "demo",
    source = origin,
  ) =>
    send(
      new Request("https://test.supabase.co/functions/v1/nova/api/v1/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          origin: source,
          authorization: "Bearer " + bearer,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  return { api, call, count: () => calls };
}

test("R55 : démarrage anonyme, contrôle du jeton et CORS", async () => {
  const { call } = publicFixture();
  const invalid = await call(
    "space",
    undefined,
    "demo",
    "https://autre.example",
  );
  assert.equal(invalid.status, 403);
  assert.equal(invalid.headers.has("access-control-allow-origin"), false);
  assert.equal((await call("auth/login", {})).status, 403);
  assert.equal((await call("auth/demo", {})).status, 400);
  assert.equal(
    (await call("auth/demo", { captchaToken: "invalid" })).status,
    401,
  );
  const valid = await call("auth/demo", { captchaToken: "captcha" });
  assert.equal(valid.status, 200);
  assert.equal(
    valid.headers.get("access-control-allow-origin"),
    "https://exemple.pages.dev",
  );
  assert.equal(valid.headers.get("set-cookie"), null);
  assert.equal((await call("space", undefined, "expire")).status, 401);
  assert.equal((await call("space")).status, 200);
});
test("R55 : pas d'appel avec moteur interdit, texte libre ou sans accord", async () => {
  const { call, count } = publicFixture();
  const body = {
    request_id: randomUUID(),
    mode: "open_source",
    text: "Ouvre mes notes",
    consent: true,
  };
  for (const mode of ["cloud", "local"])
    assert.equal((await call("commands", { ...body, mode })).status, 403);
  assert.equal(
    (await call("commands", { ...body, consent: false })).status,
    403,
  );
  assert.equal(
    (await call("commands", { ...body, text: "Ma note personnelle" })).status,
    422,
  );
  assert.equal(count(), 0);
  const result = await call("commands", body);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).simulated, true);
  assert.equal(count(), 1);
});
test("R55 : cible erronée, quota et indisponibilité ne déclenchent pas de reprise", async () => {
  const { api, call } = publicFixture();
  const body = {
    request_id: randomUUID(),
    mode: "open_source",
    text: "Ouvre mes notes",
    consent: true,
  };
  api.preview = async () => ({
    status: "completed",
    request_id: body.request_id,
    target: "events",
  });
  assert.equal((await call("commands", body)).status, 503);
  api.preview = async () => ({ status: "quota_exceeded" });
  assert.equal((await call("commands", body)).status, 429);
  let calls = 0;
  api.preview = async () => {
    calls++;
    throw new Error("détails confidentiels");
  };
  const response = await call("commands", body);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
  assert.equal(calls, 1);
  api.space = async () => ({
    profile: { user_id: randomUUID(), theme: "dark", is_demo: true },
    tasks: [],
    notes: [],
  });
  assert.equal((await call("space")).status, 503);
});
