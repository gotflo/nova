import { expect, test, type Page } from "@playwright/test";
import { audit } from "./audit";

const input = (page: Page) => page.getByRole("textbox", { name: "Écris ta demande" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const micCalls = (page: Page) => page.evaluate(() => document.documentElement.dataset.micCalls ?? "0");

test.beforeEach(async ({ page }) => {
  // Refuser à la frontière du navigateur, y compris en cas d'écoute accidentelle au démarrage.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          const data = document.documentElement.dataset;
          data.micCalls = String(Number(data.micCalls ?? 0) + 1);
          throw new DOMException("Permission refusée", "NotAllowedError");
        },
      },
    });
  });
  await page.goto("/");
  // La date est renseignée côté client après l'hydratation de l'export statique.
  await expect(page.locator("main header p")).not.toBeEmpty();
  await expect(button(page, "Micro coupé")).toBeVisible();
  expect(await micCalls(page)).toBe("0");
});

test("le manifeste autonome référence deux icônes PNG aux dimensions annoncées", async ({
  page,
  request,
}) => {
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
  const data = await manifest.json();
  expect(data).toMatchObject({
    short_name: "NOVA",
    display: "standalone",
    start_url: "/",
    lang: "fr-CA",
  });
  for (const size of [192, 512]) {
    const src = `/nova-${size}.png`;
    expect(data.icons).toContainEqual(
      expect.objectContaining({ src, sizes: `${size}x${size}`, type: "image/png" }),
    );
    const icon = await request.get(src);
    const bytes = await icon.body();
    expect(icon.headers()["content-type"]).toBe("image/png");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([size, size]);
  }
  await button(page, "Installer NOVA").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("iPhone");
  await expect(dialog).toContainText("Android");
});

test("au clavier, le montant et la date sont reconnus sans écriture", async ({ page }) => {
  const field = input(page);
  await field.fill("   ");
  await expect(button(page, "Envoyer la demande")).toBeDisabled();
  await field.fill("Douze dollars et cinquante sous");
  await field.press("Enter");
  await expect(page.getByText(/12,50\s\$\sCA.*Aucune dépense enregistrée/)).toBeVisible();
  await expect(field).toHaveValue("");
  await field.fill("Demain à 18h");
  await field.press("Tab");
  await expect(button(page, "Envoyer la demande")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/demain\sà\s18\sh.*Aucun rendez-vous créé/)).toBeVisible();
  await button(page, "Effacer le résultat").click();
  await expect(page.getByTestId("transcript")).toHaveCount(0);
});

test("le refus du micro laisse la saisie et la navigation disponibles", async ({ page }) => {
  const supported = await page.evaluate(() => !!(window.AudioContext && window.AudioWorkletNode));
  await button(page, "Parler").click();
  const message = supported ? /Le micro est désactivé/ : /ne prend pas en charge le micro/;
  await expect(page.getByText(message)).toBeVisible();
  await expect(button(page, "Micro coupé")).toBeVisible();
  await input(page).fill("Nova, ouvre mes notes");
  await input(page).press("Enter");
  const notes = page.getByRole("dialog", { name: "Notes" });
  await expect(notes).toContainText("Liste de courses");
  await expect(notes.getByRole("button", { name: "Fermer" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(notes).toHaveCount(0);
  expect(await micCalls(page)).toBe(supported ? "1" : "0");
});

test("l'entraînement reste inactif sans consentement et sans prises", async ({ page }) => {
  await button(page, "Activer la veille").click();
  const dialog = page.getByRole("dialog", { name: "Réveil vocal" });
  const samples = dialog.getByRole("button", { name: /^Enregistrer/ });
  await expect(samples).toHaveCount(4);
  for (const sample of await samples.all()) await expect(sample).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await expect(samples.first()).toBeEnabled();
  await expect(dialog.getByRole("button", { name: /Entraîner/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await micCalls(page)).toBe("0");
});

test("les tâches d'exemple restent en mémoire jusqu'au rechargement", async ({ page }) => {
  const main = page.getByRole("main");
  const task = main.getByRole("checkbox", { name: "Faire les courses" });
  await expect(task).not.toBeChecked();
  await task.check();
  await main.getByRole("button", { name: "Voir la rubrique Tâches" }).click();
  const dialog = page.getByRole("dialog", { name: "Tâches" });
  await expect(dialog.getByRole("checkbox", { name: "Faire les courses" })).toBeChecked();
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await page.reload();
  await expect(task).not.toBeChecked();
});

test("une coupure bloque les demandes et le retour en ligne ne les rejoue pas", async ({
  page,
  context,
}) => {
  await input(page).fill("Ouvre mes notes");
  await context.setOffline(true);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("hors ligne");
  await expect(input(page)).toBeDisabled();
  for (const action of ["Parler", "Activer la veille", "Envoyer la demande"]) {
    await expect(button(page, action)).toBeDisabled();
  }
  await context.setOffline(false);
  await expect(input(page)).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("transcript")).toHaveCount(0);
});

test("le service worker ouvre la page de secours pendant une coupure", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Contrôle de la navigation hors ligne dans Chromium");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto("/?essai-hors-ligne");
  await expect(page.getByRole("heading", { name: /hors ligne/ })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Réessayer" }).click();
  await expect(input(page)).toBeEnabled();
  expect(await micCalls(page)).toBe("0");
});

test("l'accueil s'adapte aux petits écrans et le menu ouvre les réglages", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1280, 1024, 768, 430, 390, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `Débordement à ${width}px`).toBeLessThanOrEqual(0);
    await expect(input(page)).toBeVisible();
  }
  await button(page, "Menu").click();
  await page.getByRole("dialog").getByRole("button", { name: "Réglages" }).click();
  const settings = page.getByRole("dialog", { name: "Réglages" });
  await expect(settings).toContainText("Whisper Base");
  await settings.getByRole("combobox").selectOption("ok-nova");
  await expect(settings.getByRole("combobox")).toHaveValue("ok-nova");
});

test("axe-core vérifie l'accueil dans les thèmes clair et sombre", async ({ page }) => {
  for (const mode of ["light", "dark"]) {
    if (mode === "dark") {
      await button(page, "Mode sombre").click();
      await page.reload();
      await expect(button(page, "Mode clair")).toBeVisible();
    }
    await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", mode);
    expect(await audit(page), mode).toEqual([]);
    for (const name of ["Tâches", "Réglages", "Aide"]) {
      await page.getByRole("complementary").getByRole("button", { name, exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await audit(page), `${name}, ${mode}`).toEqual([]);
      await page.getByRole("dialog").getByRole("button", { name: "Fermer", exact: true }).click();
    }
  }
});
