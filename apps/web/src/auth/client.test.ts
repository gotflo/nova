import { afterEach, expect, it, vi } from "vitest";

const profile = { user_id: "91ab7c72-d2ca-49da-93ae-e6757717a915", theme: "system", is_demo: true };
const demo = {
  profile,
  notes: [],
  tasks: [],
  events: [],
  expenses: [],
  day: { date: "2026-12-20", total_cents: 0 },
};
const root = "https://nova-test.supabase.co/functions/v1/nova";
function setup(mode: string) {
  vi.stubEnv("NEXT_PUBLIC_NOVA_MODE", mode);
  vi.stubEnv("NEXT_PUBLIC_NOVA_EDGE", root);
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "fixture");
  const send = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", send);
  return send;
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("sans configuration publique, aucun appel ni tentative de connexion", async () => {
  const send = setup("disabled");
  const api = await import("./client");
  expect(await api.getSpace()).toBeNull();
  await expect(api.login("a@example.test", "fictif")).rejects.toThrow();
  await expect(api.startDemo("fixture")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
it("la démo exige le défi et envoie seulement le jeton éphémère à sa fonction Edge", async () => {
  const send = setup("public");
  const api = await import("./client");
  expect(await api.getSpace()).toBeNull();
  await expect(api.startDemo("")).rejects.toThrow();
  await expect(api.login("a@example.test", "fictif")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  send
    .mockResolvedValueOnce(Response.json({ token: "invitation" }))
    .mockResolvedValueOnce(Response.json(demo))
    .mockResolvedValueOnce(Response.json({ closed: true }));
  expect(await api.startDemo("challenge")).toEqual(demo);
  await api.logout();
  expect(await api.getSpace()).toBeNull();
  expect(send.mock.calls.map(([url]) => url)).toEqual(
    ["auth/demo", "space", "auth/logout"].map((p) => root + "/api/v1/" + p),
  );
  for (const [, options] of send.mock.calls) {
    expect(options?.credentials).toBe("omit");
    expect(options?.cache).toBe("no-store");
    expect(options?.redirect).toBe("error");
  }
  expect(new Headers(send.mock.calls[1][1]?.headers).get("authorization")).toBe("Bearer invitation");
});
it("la lecture privée reste de même origine et refuse un profil anonyme", async () => {
  const send = setup("private");
  const api = await import("./client");
  send
    .mockResolvedValueOnce(Response.json(demo))
    .mockResolvedValueOnce(new Response("", { status: 401 }));
  await expect(api.getSpace()).rejects.toThrow();
  expect(await api.getSpace()).toBeNull();
  expect(send.mock.calls[0][0]).toBe("/api/v1/space");
  expect(send.mock.calls[0][1]?.credentials).toBe("same-origin");
});
it("une indisponibilité n'entraîne aucune relance cachée", async () => {
  const send = setup("private");
  const api = await import("./client");
  send.mockResolvedValueOnce(new Response("", { status: 503 }));
  await expect(api.getSpace()).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

const reply = { decision: "executer", message: "C'est fait." };
it("une fiche, son annulation et une période passent par leurs propres routes", async () => {
  const send = setup("private");
  const api = await import("./client");
  const period = { from: "2026-12-14", until: "2026-12-21", events: [], expenses: [], total_cents: 0 };
  send
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(Response.json(period));
  await api.manual({ name: "create_note", title: "Clé", body: "" });
  await api.undo(profile.user_id);
  expect(await api.getPeriod("2026-12-14", "2026-12-21")).toEqual(period);
  expect(send.mock.calls.map(([url]) => url)).toEqual([
    "/api/v1/records",
    "/api/v1/undo",
    "/api/v1/period/2026-12-14/2026-12-21",
  ]);
  const [first, second] = send.mock.calls.map(([, options]) =>
    JSON.parse(String(options?.body ?? "{}")),
  );
  expect(first.action).toEqual({ name: "create_note", title: "Clé", body: "" });
  expect(second.token).toBe(profile.user_id);
  expect(second.request_id).not.toBe(first.request_id);
});
it("une session close se reconnaît à la lecture d'une période, et la démo n'en lit aucune", async () => {
  const send = setup("private");
  let api = await import("./client");
  send.mockResolvedValueOnce(new Response("", { status: 401 }));
  await expect(api.getPeriod("2026-12-14", "2026-12-21")).rejects.toMatchObject({ status: 401 });
  vi.resetModules();
  const silent = setup("public");
  api = await import("./client");
  await expect(api.getPeriod("2026-12-14", "2026-12-21")).rejects.toMatchObject({ status: 401 });
  expect(silent).not.toHaveBeenCalled();
});

const note = { kind: "note", id: profile.user_id, title: "Chalet", body: "", version: 3 };
it("une fiche reprise garde son identifiant et une réponse perdue se vérifie sans la renvoyer", async () => {
  const send = setup("private");
  const api = await import("./client");
  const id = "5f2b7f2e-6d1e-4e0f-9b64-0f3a5f1c2d3e";
  send
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(Response.json({ request_id: id, status: "completed", target: "notes" }));
  const answer = await api.manual({ name: "create_note", title: "Clé", body: "" }, id);
  expect(answer).toMatchObject({ decision: "executer", target: "notes" });
  expect(JSON.parse(String(send.mock.calls[0][1]?.body)).request_id).toBe(id);
  expect(send.mock.calls.map(([url]) => url)).toEqual(["/api/v1/records", "/api/v1/commands/" + id]);
});
it("la version actuelle d'une fiche, ou rien si elle a été supprimée", async () => {
  const send = setup("private");
  const api = await import("./client");
  send
    .mockResolvedValueOnce(Response.json(note))
    .mockResolvedValueOnce(new Response("", { status: 404 }))
    .mockResolvedValueOnce(new Response("", { status: 503 }));
  expect(await api.getItem("note", note.id)).toEqual(note);
  expect(send.mock.calls[0][0]).toBe("/api/v1/items/note/" + note.id);
  expect(await api.getItem("note", note.id)).toBeUndefined();
  await expect(api.getItem("note", note.id)).rejects.toMatchObject({ status: 503 });
});
it("une panne de réseau se dit en français", async () => {
  const send = setup("private");
  const api = await import("./client");
  send.mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(api.getSpace()).rejects.toThrow("NOVA est injoignable.");
});
