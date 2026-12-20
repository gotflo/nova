import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

const passwordA = process.env.NOVA_TEST_PASSWORD_A;
const passwordB = process.env.NOVA_TEST_PASSWORD_B;

test.skip(!passwordA || !passwordB, "Exécuter avec les deux comptes de recette locaux.");
// Les traces contiennent les corps de formulaire et les cookies de session.
test.use({ trace: "off", screenshot: "off", video: "off" });
const notesUrl = "/espace/?vue=notes";
const tasksUrl = "/espace/?vue=tasks";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const marker = (page: Page) => page.getByText("Repère A", { exact: true });
const task = (page: Page) => page.getByText("Dossier Azur", { exact: true });

async function login(page: Page, account: "a" | "b") {
  await page.getByLabel("Courriel", { exact: true }).fill(account + "@example.test");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill((account === "a" ? passwordA : passwordB)!);
  await button(page, "Se connecter").click();
  await expect(button(page, "Se déconnecter")).toBeVisible();
}
async function logout(page: Page) {
  await button(page, "Se déconnecter").click();
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await expect(task(page)).toHaveCount(0);
}

test("R04 · le lien direct exige la connexion et le rechargement conserve la session", async ({
  page,
}) => {
  const document = await page.goto(notesUrl);
  expect(await document!.text()).not.toContain("Repère A");
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await login(page, "a");
  await expect(marker(page)).toBeVisible();
  await page.reload();
  await expect(marker(page)).toBeVisible();
  await logout(page);
  await page.reload();
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
});

test("l’accueil mène à l’espace sans demander l’accès au micro", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Mon espace" }).click();
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(page.getByLabel("Mot de passe", { exact: true })).toHaveValue("");
  await expect(marker(page)).toHaveCount(0);
});

test("R05 · deux profils de navigateur ne partagent ni les tâches ni les notes", async ({
  browser,
  page,
}) => {
  const other = await browser.newContext({ baseURL: new URL(test.info().project.use.baseURL!).origin });
  try {
    await page.goto(tasksUrl);
    await login(page, "a");
    await expect(task(page)).toBeVisible();
    const b = await other.newPage();
    await b.goto(tasksUrl);
    await login(b, "b");
    await expect(b.getByRole("heading", { name: "Tâches" })).toBeVisible();
    await expect(task(b)).toHaveCount(0);
    await button(b, "Notes").click();
    await expect(b.getByText("Aucune note pour le moment.")).toBeVisible();
    await expect(marker(b)).toHaveCount(0);
    await logout(b);
    await page.bringToFront();
    await page.reload();
    await expect(task(page)).toBeVisible();
    await logout(page);
  } finally {
    await other.close();
  }
});

test("R06 · le retour arrière et la reconnexion ne restaurent pas le contenu précédent", async ({
  page,
}) => {
  await page.goto(notesUrl);
  await login(page, "a");
  await expect(marker(page)).toBeVisible();
  await button(page, "Tâches").click();
  await expect(task(page)).toBeVisible();
  await button(page, "Notes").click();
  await expect(marker(page)).toBeVisible();
  const field = page.getByRole("textbox", { name: "Écris ta demande" });
  await field.fill("Brouillon à effacer");
  await logout(page);
  await page.goBack();
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await expect(task(page)).toHaveCount(0);
  await login(page, "b");
  await expect(field).toHaveValue("");
  await field.fill("Ouvre mes notes");
  await field.press("Enter");
  await expect(page.getByText("Aucune note pour le moment.")).toBeVisible();
  await field.fill("Modifie la dernière note");
  await field.press("Enter");
  await expect(page.getByText(/Aucune modification/)).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await logout(page);
  await login(page, "a");
  await expect(marker(page)).toBeVisible();
  await logout(page);
});

test("R06 · la fermeture d’un autre onglet supprime les données de la page courante", async ({
  page,
  context,
}) => {
  await page.goto(notesUrl);
  await login(page, "a");
  await expect(marker(page)).toBeVisible();
  const second = await context.newPage();
  await second.goto(tasksUrl);
  await expect(task(second)).toBeVisible();
  await logout(second);
  await expect(marker(page)).toHaveCount(0);
  await page.bringToFront();
  await expect(button(page, "Se connecter")).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
});

test("connexion et espace personnel accessibles du mobile au bureau", async ({ page }) => {
  await page.goto(notesUrl);
  await expect(button(page, "Se connecter")).toBeVisible();
  for (const connected of [false, true]) {
    if (connected) await login(page, "a");
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 375, 390, 430, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 840 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
    }
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      audit.violations.map((issue) => ({ id: issue.id, nodes: issue.nodes.map((node) => node.target) })),
    ).toEqual([]);
  }
  await logout(page);
});
