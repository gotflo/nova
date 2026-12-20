import { afterEach, expect, it, vi } from "vitest";

const profile = { user_id: "91ab7c72-d2ca-49da-93ae-e6757717a915", theme: "system", is_demo: true };
const demo = { profile, notes: [], tasks: [] };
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
it("une indisponibilité n’entraîne aucune relance cachée", async () => {
  const send = setup("private");
  const api = await import("./client");
  send.mockResolvedValueOnce(new Response("", { status: 503 }));
  await expect(api.getSpace()).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});
