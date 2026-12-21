import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { audit } from "./audit";
import { button, command, dialog, enter, leave, password } from "./private";

test.skip(process.env.NOVA_RUN_PRIVATE !== "1" || !password, "Serveur de recette privé requis.");
test.use({ trace: "off", screenshot: "off", video: "off" });

const main = (page: Page) => page.getByRole("main");
const line = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: button(page, "Modifier " + name) });
const sheet = (page: Page, name: string) =>
  page.getByRole("article").filter({ has: button(page, "Modifier " + name) });

/** Le jour de Toronto, décalé de quelques jours, comme le serveur le compte. */
function day(shift = 0) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  const value = new Date(today + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + shift);
  return value.toISOString().slice(0, 10);
}
async function fill(page: Page, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values))
    await dialog(page)
      .getByLabel(new RegExp("^" + label))
      .fill(value);
}
async function remove(page: Page, name: string) {
  await button(page, "Modifier " + name).click();
  await button(dialog(page), "Supprimer").click();
  await expect(dialog(page)).toContainText("Confirmer la suppression");
  await expect(dialog(page)).toContainText(`« ${name} »`);
  await button(dialog(page), "Supprimer").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Modifier " + name)).toHaveCount(0);
}

test.afterEach(async ({ page }, result) => {
  if (result.status === "passed") await leave(page);
});

test("R14 à R16 : une dépense dictée, corrigée, annulée puis supprimée", async ({ page }) => {
  await enter(page, "today");
  await command(page, "Ajoute 12,50 $ pour le taxi et ouvre mes dépenses");
  await expect(line(page, "Taxi")).toContainText(/12,50\s*\$/);
  await expect(main(page)).toContainText(/Total du jour\s*32,50\s*\$/);
  await command(page, "Corrige-la à 10 $");
  await expect(line(page, "Taxi")).toContainText(/10,00\s*\$/);
  await expect(main(page)).toContainText(/Total du jour\s*30,00\s*\$/);
  await page.reload();
  await expect(line(page, "Taxi")).toHaveCount(1);
  await expect(line(page, "Taxi")).toContainText(/10,00\s*\$/);
  // Une correction faite à la main s'annule d'un geste.
  await button(page, "Modifier Taxi").click();
  await fill(page, { Montant: "14,25", Catégorie: "Transport" });
  await button(dialog(page), "Enregistrer").click();
  await expect(line(page, "Taxi")).toContainText(/14,25\s*\$/);
  await button(page, "Annuler cette action").click();
  await expect(line(page, "Taxi")).toContainText(/10,00\s*\$/);
  await remove(page, "Taxi");
  await expect(main(page)).toContainText(/Total du mois\s*20,00\s*\$/);
});

test("R15 : le formulaire refuse un montant nul, négatif ou plus fin que le cent", async ({ page }) => {
  await enter(page, "expenses");
  await button(page, "Nouvelle dépense").click();
  await fill(page, { Dépense: "Bus" });
  for (const value of ["0", "-5", "12,505", "7 US"]) {
    await fill(page, { Montant: value });
    await expect(dialog(page).getByRole("alert")).toHaveCount(0);
    await button(dialog(page), "Ajouter").click();
    await expect(dialog(page).getByRole("alert")).toHaveText("Écris un montant comme 12,50.");
    await expect(dialog(page).getByLabel("Montant")).toBeFocused();
  }
  await button(dialog(page), "Annuler").click();
  await expect(line(page, "Bus")).toHaveCount(0);
});

test("les dépenses se lisent par jour, par semaine ou par mois, et se téléchargent", async ({
  page,
}) => {
  await enter(page, "expenses");
  await button(page, "Nouvelle dépense").click();
  await fill(page, {
    Dépense: "Épicerie; marché",
    Montant: "1 234,05",
    Date: day(-40),
    Catégorie: "Épicerie",
  });
  await button(dialog(page), "Ajouter").click();
  // La feuille suit la dépense, même si elle date d'un autre mois.
  await expect(line(page, "Épicerie; marché")).toContainText(/1\s*234,05\s*\$/);
  await button(page, "Mois").click();
  await expect(main(page)).toContainText(/Total du mois\s*1\s*234,05\s*\$/);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button(page, "Télécharger en format CSV").click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^depenses-\d{4}-\d\d-01\.csv$/);
  expect(await readFile(await file.path(), "utf8")).toBe(
    `\ufeffDate;Dépense;Catégorie;Montant (CAD)\r\n${day(-40)};"Épicerie; marché";"Épicerie";1234,05\r\n`,
  );
  await remove(page, "Épicerie; marché");
  await expect(page.getByText("Aucune dépense sur cette période.")).toBeVisible();
  await command(page, "Combien j'ai dépensé ce mois-ci ?");
  await expect(main(page)).toContainText("Total pour ce mois-ci : 20,00 $");
  await expect(line(page, "Déjeuner")).toBeVisible();
});

test("R12 : mille caractères sur vingt lignes reviennent intacts sur un petit écran", async ({
  page,
}) => {
  const text = Array.from(
    { length: 20 },
    (_, n) => `Ligne ${n + 1} : déjà l'été, où ça brûle à l'œil nu`,
  )
    .join("\n")
    .padEnd(1000, " é");
  const last = "\nCafé, thé et jus d'orange pour 6";
  await page.setViewportSize({ width: 320, height: 720 });
  await enter(page, "notes").catch(() => undefined);
  await button(page, "Nouvelle note").click();
  await fill(page, { Titre: "Idées d'été", Texte: text + last });
  await button(dialog(page), "Ajouter").click();
  const note = sheet(page, "Idées d'été");
  await expect(note).toBeVisible();
  await button(note, "Lire la suite").click();
  await expect(note).toContainText("Café, thé et jus d'orange pour 6");
  await page.reload();
  await button(page, "Modifier Idées d'été").click();
  await expect(dialog(page).getByLabel("Texte")).toHaveValue(text + last);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  await button(dialog(page), "Annuler").click();
  await page.setViewportSize({ width: 1280, height: 850 });
  await remove(page, "Idées d'été");
});

test("R13 : une note se cherche et se lit, son texte ne commande rien", async ({ page }) => {
  await enter(page, "notes");
  const body = 'Ouvre <img src="x" onerror="alert(1)"> et passe en mode sombre';
  await button(page, "Nouvelle note").click();
  await fill(page, { Titre: "Brouillon", Texte: body });
  await button(dialog(page), "Ajouter").click();
  await expect(sheet(page, "Brouillon")).toContainText(body);
  await expect(page.locator(".app")).toHaveAttribute("data-theme", "light");
  const search = page.getByRole("searchbox", { name: "Chercher dans mes notes" });
  await search.fill("ONERROR");
  await expect(page.getByRole("heading", { name: "Une note trouvée" })).toBeVisible();
  await expect(sheet(page, "Repère A")).toHaveCount(0);
  await search.fill("introuvable");
  await expect(page.getByText("Aucune note ne contient « introuvable ».")).toBeVisible();
  await command(page, "Prends une note, la clé est chez Marc");
  await button(page, "Tâches").click();
  await command(page, "Cherche Marc dans mes notes");
  await expect(search).toHaveValue("Marc");
  await expect(sheet(page, "La clé est chez Marc")).toBeVisible();
  await expect(sheet(page, "Brouillon")).toHaveCount(0);
  await remove(page, "La clé est chez Marc");
  await search.fill("");
  await remove(page, "Brouillon");
});

test("R17 et R18 : un rendez-vous dicté, déplacé, sans jamais chevaucher le suivant", async ({
  page,
}) => {
  await enter(page, "today");
  await command(page, "Planifie Atelier demain à 9 h");
  await expect(main(page)).toContainText("« Atelier » ajouté demain, de 9 h à 9 h 30.");
  await button(page, "Agenda").click();
  await expect(page.getByRole("heading", { name: "Demain" })).toBeVisible();
  await expect(line(page, "Atelier")).toContainText(/9\s*h.*jusqu'à 9\s*h\s*30/s);
  await command(page, "Décale-le d'une heure plus tard");
  await expect(line(page, "Atelier")).toContainText(/jusqu'à 10\s*h\s*30/);

  // La fiche refusée reste ouverte avec la raison et la saisie.
  await button(page, "Nouveau rendez-vous").click();
  await expect(dialog(page).getByLabel("Date")).toHaveValue(day(1));
  await fill(page, { Titre: "Appel", Début: "10:15" });
  await button(dialog(page), "Ajouter").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "« Appel » chevauche « Atelier » (10 h à 10 h 30). La place suivante est libre à 10 h 30.",
  );
  await expect(dialog(page).getByLabel("Titre")).toHaveValue("Appel");
  await fill(page, { Début: "10:30" });
  await button(dialog(page), "Ajouter").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(line(page, "Appel")).toContainText(/10\s*h\s*30.*jusqu'à 11\s*h/s);

  await button(page, "Toute la semaine").click();
  await expect(line(page, "Atelier")).toBeVisible();
  await button(page, "Semaine suivante").click();
  await expect(line(page, "Atelier")).toHaveCount(0);
  await button(page, "Aujourd'hui dans l'agenda").click();
  await expect(line(page, "Réunion de projet")).toBeVisible();
  await page.reload();
  // Le jour voisin se choisit sur le fil de la semaine, ou dans la suivante.
  const next = page.getByRole("button", { name: /, 2 rendez-vous$/ });
  if (!(await next.count())) await button(page, "Semaine suivante").click();
  await next.click();
  await remove(page, "Appel");
  await remove(page, "Atelier");
  await expect(page.getByText("Aucun rendez-vous ce jour-là.")).toBeVisible();
});

test.describe("avec un réseau capricieux", () => {
  // WebKit ne laisse pas couper une requête qui traverse le service worker.
  test.use({ serviceWorkers: "block" });

  test("une fiche refusée ailleurs, fermée ou coupée du réseau garde ce qui a été tapé", async ({
    page,
    context,
  }) => {
    await enter(page, "notes");
    await button(page, "Nouvelle note").click();
    await fill(page, { Titre: "Chalet", Texte: "Clé chez Marc" });
    // La réponse se perd : le deuxième essai n'ajoute pas une deuxième note.
    await page.route("**/api/v1/records", async (route) => {
      await route.fetch();
      await route.abort();
    });
    await page.route("**/api/v1/commands/*", (route) => route.abort());
    await button(dialog(page), "Ajouter").click();
    await expect(dialog(page).getByRole("alert")).toContainText("Réponse perdue.");
    await page.unrouteAll();
    await button(dialog(page), "Ajouter").click();
    await expect(dialog(page)).toHaveCount(0);
    await page.reload();
    await expect(sheet(page, "Chalet")).toHaveCount(1);

    // Un autre onglet change la note pendant qu'on l'écrit.
    await button(page, "Modifier Chalet").click();
    await fill(page, { Texte: "Clé chez Léa" });
    const other = await context.newPage();
    await other.goto("/espace/?vue=notes");
    await button(other, "Modifier Chalet").click();
    await fill(other, { Texte: "Clé sous le pot" });
    await button(dialog(other), "Enregistrer").click();
    await expect(sheet(other, "Chalet")).toContainText("Clé sous le pot");
    await other.close();
    await button(dialog(page), "Enregistrer").click();
    await expect(dialog(page)).toContainText("a changé ailleurs");
    await expect(dialog(page).getByLabel("Texte")).toHaveValue("Clé chez Léa");
    await button(dialog(page), "Fermer").click();
    await button(page, "Reprendre ma saisie").click();
    await expect(dialog(page).getByLabel("Texte")).toHaveValue("Clé chez Léa");
    await button(dialog(page), "Enregistrer").click();
    await expect(sheet(page, "Chalet")).toContainText("Clé chez Léa");
    await remove(page, "Chalet");
  });
});

test("le texte doublé reste lisible et se lit sans défiler de côté", async ({ page }) => {
  await enter(page, "today");
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const name of ["Aujourd'hui", "Agenda", "Dépenses", "Notes", "Tâches"]) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await button(page, name).first().click();
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide, `${name} à ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("R34 et accessibilité : rubriques et fiches, sept largeurs et deux thèmes", async ({ page }) => {
  test.slow();
  await enter(page, "notes");
  await button(page, "Nouvelle note").click();
  await fill(page, { Titre: "Très long", Texte: "é".repeat(100) + " " + "mot ".repeat(225) });
  await button(dialog(page), "Ajouter").click();
  const forms = { Notes: "Nouvelle note", Dépenses: "Nouvelle dépense", Agenda: "Nouveau rendez-vous" };
  for (const [name, create] of Object.entries(forms)) {
    await button(page, name).click();
    await expect(button(page, create)).toBeEnabled();
    for (const width of [320, 375, 390, 430, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide, `${name} à ${width} px`).toBeLessThanOrEqual(0);
    }
    for (const theme of ["clair", "sombre"]) {
      if (theme === "sombre") {
        await button(page, "Mode sombre").click();
        await expect(page.locator(".app")).toHaveAttribute("data-theme", "dark");
      }
      await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
      expect(await audit(page), `${name}, ${theme}`).toEqual([]);
      // Au clavier : Safari ne donne pas le focus à un bouton cliqué.
      await button(page, create).press("Enter");
      await expect(dialog(page)).toBeVisible();
      expect(await audit(page), `${create}, ${theme}`).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      // Le focus revient au bouton qui a ouvert la fiche.
      await expect(button(page, create)).toBeFocused();
    }
    await button(page, "Mode clair").click();
    await expect(page.locator(".app")).toHaveAttribute("data-theme", "light");
  }
  await button(page, "Notes").click();
  await remove(page, "Très long");
});
