import assert from "node:assert/strict";
import test from "node:test";
import {
  createSupabase,
  SupabaseError,
} from "../../../supabase/functions/_shared/supabase.ts";

const url = "https://nova.example.test";
const key = "sb_publishable_nova_test";
const id = "cc4f27f5-6c85-4f50-a6ed-7667f10bfe9b";
const session = "d2668cee-435b-4075-8f92-9a9444b64a1f";
const requestId = "639a14cc-ad58-41b0-886d-3b30db85eb63";
// Fixtures sans signature. L'adaptateur doit toujours interroger Auth pour les vérifier.
function token(fields: Record<string, unknown>) {
  return (
    "fixture." +
    Buffer.from(JSON.stringify(fields)).toString("base64url") +
    ".test"
  );
}
function fixture(demo: boolean) {
  const user = { id, role: "authenticated", is_anonymous: demo };
  return {
    access_token: token({
      role: user.role,
      sub: id,
      is_anonymous: demo,
      session_id: session,
    }),
    refresh_token: "jamais-conserve",
    user,
    expires_in: 3600,
  };
}
const account = fixture(false);
const guest = fixture(true);

function mock(responses: Response[]) {
  const requests: Request[] = [];
  const client = createSupabase({
    url: url + "/",
    key,
    async fetch(input, init) {
      requests.push(new Request(input, init));
      const response = responses.shift();
      if (!response) throw new Error("Appel inattendu.");
      return response;
    },
  });
  return { requests, client };
}

test("configuration sans identifiants, clé privilégiée ou origine distante non chiffrée", () => {
  for (const address of [url, "http://127.0.0.1:54321", "http://kong:8000"]) {
    assert.doesNotThrow(() => createSupabase({ url: address, key }));
  }
  assert.doesNotThrow(() =>
    createSupabase({ url, key: token({ role: "anon" }) }),
  );
  for (const address of [
    "http://nova.example.test",
    "https://moi@example.test",
    url + "/rpc",
    url + "?key=a",
  ]) {
    assert.throws(
      () => createSupabase({ url: address, key }),
      /Configuration Supabase invalide/,
    );
  }
  for (const invalid of [
    "",
    "sb_secret_test",
    token({ role: "service_role" }),
    account.access_token,
  ]) {
    assert.throws(
      () => createSupabase({ url, key: invalid }),
      /Configuration Supabase invalide/,
    );
  }
});

test("connexion privée, validation auprès du serveur puis révocation de cette seule session", async () => {
  const { client, requests } = mock([
    Response.json(account),
    Response.json(account.user),
    new Response(null, { status: 204 }),
    new Response(null, { status: 403 }),
  ]);
  const login = await client.login("a@example.test", " Mot de passe fictif ");
  assert.deepEqual(login, { token: account.access_token, expiresIn: 3600 });
  assert.deepEqual(await client.verify(login.token), { id, isDemo: false });
  await client.logout(login.token);
  assert.equal(await client.verify(login.token), null);
  assert.deepEqual(
    requests.map((r) => [r.method, r.url]),
    [
      ["POST", url + "/auth/v1/token?grant_type=password"],
      ["GET", url + "/auth/v1/user"],
      ["POST", url + "/auth/v1/logout?scope=local"],
      ["GET", url + "/auth/v1/user"],
    ],
  );
  assert.deepEqual(await requests[0].json(), {
    email: "a@example.test",
    password: " Mot de passe fictif ",
  });
  assert.equal(requests[0].headers.has("authorization"), false);
  for (const req of requests) {
    assert.equal(req.headers.get("apikey"), key);
    assert.equal(req.redirect, "error");
    assert.equal(req.credentials, "omit");
  }
  for (const req of requests.slice(1))
    assert.equal(req.headers.get("authorization"), "Bearer " + login.token);
});

test("démo Turnstile obligatoire, refus sans repli et sans appel pour les entrées invalides", async () => {
  const { client, requests } = mock([
    new Response(null, { status: 400 }),
    Response.json(guest),
    Response.json(guest.user),
  ]);
  for (const challenge of ["", "  ", "x".repeat(2049)])
    assert.equal(await client.anonymous(challenge), null);
  assert.equal(requests.length, 0);
  assert.equal(await client.anonymous("refuse"), null);
  assert.equal(requests.length, 1);
  const result = await client.anonymous("challenge");
  assert.deepEqual(result, { token: guest.access_token, expiresIn: 3600 });
  assert.deepEqual(await client.verify(result.token), { id, isDemo: true });
  assert.equal(requests[1].url, url + "/auth/v1/signup");
  assert.equal(requests[1].headers.has("authorization"), false);
  assert.deepEqual(await requests[1].json(), {
    data: {},
    gotrue_meta_security: { captcha_token: "challenge" },
  });
});

test("échec fermé pour une identité incohérente, une réponse incomplète ou un rôle privilégié", async () => {
  const { client, requests } = mock([
    Response.json(guest),
    Response.json(account),
    Response.json({ ...account, expires_in: 0 }),
    Response.json({ ...account.user, id: requestId }),
    Response.json({ ...account.user, is_anonymous: true }),
  ]);
  assert.equal(await client.login("a@example.test", "test"), null);
  assert.equal(await client.anonymous("challenge"), null);
  assert.equal(await client.login("a@example.test", "test"), null);
  assert.equal(await client.verify(account.access_token), null);
  assert.equal(await client.verify(account.access_token), null);
  for (const invalid of [
    "",
    "jeton",
    token({ role: "service_role" }),
    token({ role: "anon" }),
    key,
  ]) {
    assert.equal(await client.verify(invalid), null);
    await assert.rejects(client.space(invalid), { status: 401 });
  }
  assert.equal(requests.length, 5);
});

test("RPC PostgREST sur des chemins fixes, avec le jeton du propriétaire de chaque demande", async () => {
  const response = {
    request_id: requestId,
    target: "notes",
    status: "completed",
  };
  const { client, requests } = mock([
    Response.json({ notes: [] }),
    Response.json(response),
    Response.json(null),
  ]);
  const args = {
    p_request_id: requestId,
    p_signature: "a".repeat(64),
    p_target: "notes",
    p_owner_id: id,
  };
  assert.deepEqual(await client.space(account.access_token), { notes: [] });
  assert.deepEqual(await client.preview(guest.access_token, args), response);
  assert.equal(await client.command(account.access_token, requestId), null);
  assert.deepEqual(
    requests.map((req) => req.url),
    ["space", "preview", "command"].map((p) => url + "/rest/v1/rpc/nova_" + p),
  );
  assert.deepEqual(
    requests.map((req) => req.headers.get("authorization")),
    [account, guest, account].map((user) => "Bearer " + user.access_token),
  );
  assert.deepEqual(await Promise.all(requests.map((req) => req.json())), [
    {},
    {
      p_request_id: requestId,
      p_signature: args.p_signature,
      p_target: "notes",
    },
    { p_request_id: requestId },
  ]);
});

test("réseau, quotas et refus RPC renvoient des erreurs génériques sans répétition", async () => {
  for (const [input, status] of [
    [429, 429],
    [500, 503],
    [403, 401],
    [200, 503],
    [0, 503],
  ]) {
    const { client, requests } = mock(
      input ? [new Response("contenu sensible", { status: input })] : [],
    );
    await assert.rejects(client.space(account.access_token), (error) => {
      assert.ok(error instanceof SupabaseError);
      assert.equal(error.status, status);
      assert.equal(error.message, "Le service n’a pas pu traiter la demande.");
      return true;
    });
    assert.equal(requests.length, 1);
  }
});
