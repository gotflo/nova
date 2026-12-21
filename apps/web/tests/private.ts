import { expect, type Locator, type Page } from "@playwright/test";

export const password = process.env.NOVA_TEST_PASSWORD_A;
export const button = (root: Page | Locator, name: string) =>
  root.getByRole("button", { name, exact: true });
export const dialog = (page: Page) => page.getByRole("dialog");

/** Ouvre l'espace du premier compte de recette sur une rubrique. */
export async function enter(page: Page, view: string) {
  await page.goto("/espace/?vue=" + view);
  await page.getByLabel("Courriel", { exact: true }).fill("a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill(password!);
  await button(page, "Se connecter").click();
  await expect(button(page, "Se déconnecter")).toBeVisible();
}
export async function leave(page: Page) {
  await button(page, "Se déconnecter").click();
  await expect(button(page, "Se connecter")).toBeVisible();
}

export async function command(page: Page, text: string) {
  const field = page.getByRole("textbox", { name: "Écris ta demande" });
  await field.fill(text);
  // L'envoi reste bloqué tant que la demande précédente n'est pas terminée.
  await expect(button(page, "Envoyer la demande")).toBeEnabled();
  const [response] = await Promise.all([
    page.waitForResponse("**/api/v1/commands"),
    field.press("Enter"),
  ]);
  expect(response.ok()).toBe(true);
  return response.request().postDataJSON();
}
