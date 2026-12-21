import { expect, test, type Locator, type Page } from "@playwright/test";
import { audit } from "./audit";
import { button, command, dialog, enter, leave, password } from "./private";

test.skip(process.env.NOVA_RUN_PRIVATE !== "1" || !password, "Serveur de recette privé requis.");
test.use({ trace: "off", screenshot: "off", video: "off" });

const task = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: button(page, "Modifier " + title) });

async function create(page: Page, title: string, date?: string) {
  await button(page, "Nouvelle tâche").click();
  const form = dialog(page);
  await form.getByLabel("Titre", { exact: true }).fill(title);
  if (date) await form.getByLabel("Échéance", { exact: true }).fill(date);
  await button(form, "Créer la tâche").click();
  await expect(task(page, title)).toBeVisible();
}

async function remove(page: Page, row: Locator, title: string) {
  await button(row, "Supprimer " + title).click();
  await expect(dialog(page)).toContainText(title);
  await button(dialog(page), "Supprimer").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(row).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await enter(page, "tasks");
  await expect(task(page, "Dossier Azur")).toBeVisible();
});
test.afterEach(async ({ page }, result) => {
  if (result.status === "passed") await leave(page);
});

test("R07 à R08 : le bilan du jour concorde avec les listes et le thème persiste", async ({ page }) => {
  await button(page, "Aujourd'hui").click();
  const summary = page.getByRole("region", { name: "Aujourd'hui" });
  await expect(summary).toContainText("Dossier Azur");
  await expect(summary).toContainText(/20,00\s*\$/);
  await button(page, "Agenda").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Réunion de projet" })).toContainText(
    /18\s*h/,
  );
  await button(page, "Aujourd'hui").click();
  await button(page, "Dépenses").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Déjeuner" })).toContainText(/7,50\s*\$/);
  await expect(page.getByRole("listitem").filter({ hasText: "Transport" })).toContainText(/12,50\s*\$/);
  await expect(page.getByRole("main")).toContainText(/20,00\s*\$/);
  await button(page, "Aujourd'hui").click();
  await command(page, "Ouvre les notes");
  await expect(page.getByText("Repère A", { exact: true })).toBeVisible();
  await command(page, "Passe en mode sombre et retourne à l'accueil");
  await expect(summary).toBeVisible();
  await button(page, "Tâches").click();
  await page.reload();
  await expect(task(page, "Dossier Azur")).toBeVisible();
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "dark");
  await button(page, "Mode clair").click();
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "light");
});

test("R09 à R10 : créer à la main, terminer par texte, annuler puis confirmer", async ({ page }) => {
  const title = "Relire le devis";
  const row = task(page, title);
  await create(page, title);
  await command(page, "Marque Relire le devis comme terminée");
  await expect(button(row, "Rouvrir " + title)).toBeVisible();
  await page.reload();
  await expect(button(row, "Rouvrir " + title)).toBeVisible();
  for (const decision of ["Annuler", "Supprimer"]) {
    await command(page, "Supprime la tâche Relire le devis");
    await expect(dialog(page)).toContainText(title);
    await button(dialog(page), decision).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row).toHaveCount(decision === "Annuler" ? 1 : 0);
  }
  await page.reload();
  await expect(task(page, "Dossier Azur")).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("R19 : seule la nouvelle tâche change de priorité, puis le modèle sélectionné est envoyé", async ({
  page,
}) => {
  const title = "Préparer la démo";
  const row = task(page, title);
  expect(await command(page, "Crée la tâche Préparer la démo")).toMatchObject({
    mode: "local",
    model: "qwen3.5:4b",
  });
  await expect(row).toContainText("Priorité normale");
  await command(page, "Donne-lui une priorité élevée");
  await expect(row).toContainText("Priorité élevée");
  await expect(task(page, "Dossier Azur")).toContainText("Priorité normale");
  await button(page, "Réglages vocaux").click();
  await page.getByRole("combobox", { name: "Modèle local" }).selectOption("qwen3.5:9b");
  await button(dialog(page), "Fermer").click();
  expect(await command(page, "Ouvre mes notes")).toMatchObject({ mode: "local", model: "qwen3.5:9b" });
  await expect(page.getByText("Repère A", { exact: true })).toBeVisible();
  await button(page, "Tâches").click();
  await expect(row).toContainText("Priorité élevée");
  await remove(page, row, title);
});

test("R20 : corriger la date puis choisir entre deux tâches homonymes avant l'écriture", async ({
  page,
}) => {
  await create(page, "Devis", "2027-04-08");
  await create(page, "Devis à corriger", "2027-04-08");
  await button(page, "Modifier Devis à corriger").click();
  const form = dialog(page);
  await form.getByLabel("Titre", { exact: true }).fill("Devis");
  await form.getByLabel("Échéance", { exact: true }).fill("2027-04-09");
  await button(form, "Enregistrer").click();
  const rows = task(page, "Devis");
  const earlier = rows.filter({ hasText: "8 avril" });
  const later = rows.filter({ hasText: "9 avril" });
  await expect(later).toBeVisible();
  await command(page, "Termine la tâche Devis");
  const choice = page.getByRole("button", { name: /Devis.*9 avril 2027/ });
  await expect(choice).toBeVisible();
  await expect(button(page, "Terminer Devis")).toHaveCount(2);
  await choice.click();
  await expect(button(later, "Rouvrir Devis")).toBeVisible();
  await page.reload();
  await expect(button(earlier, "Terminer Devis")).toBeVisible();
  await expect(button(later, "Rouvrir Devis")).toBeVisible();
  await remove(page, earlier, "Devis");
  await remove(page, later, "Devis");
});

test("chaque rubrique et chaque fenêtre restent lisibles dans les deux thèmes", async ({ page }) => {
  for (const theme of ["clair", "sombre"]) {
    if (theme === "sombre") {
      await button(page, "Mode sombre").click();
      await expect(page.locator(".app")).toHaveAttribute("data-theme", "dark");
    }
    for (const name of ["Aujourd'hui", "Agenda", "Notes", "Dépenses", "Tâches"]) {
      await button(page, name).click();
      expect(await audit(page), `${name}, ${theme}`).toEqual([]);
    }
    for (const [name, close] of [
      ["Nouvelle tâche", "Annuler"],
      ["Réglages vocaux", "Fermer"],
      ["Supprimer Dossier Azur", "Annuler"],
    ]) {
      await button(page, name).click();
      await expect(dialog(page)).toBeVisible();
      expect(await audit(page), `${name}, ${theme}`).toEqual([]);
      await button(dialog(page), close).click();
      await expect(dialog(page)).toHaveCount(0);
    }
  }
  await button(page, "Mode clair").click();
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "light");
});
