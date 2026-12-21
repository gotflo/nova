// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { toEntry } from "./agenda";
import { Editor, eventDraft, expenseDraft, noteDraft, readCents, type Draft } from "./editor";
import { toCsv } from "./expenses";
import { sortTasks } from "./tasks";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(cleanup);

const id = "91ab7c72-d2ca-49da-93ae-e6757717a915";
function open(first: Draft, save = vi.fn()) {
  function Form() {
    const [draft, setDraft] = useState(first);
    return <Editor draft={draft} change={setDraft} save={save} busy={false} close={() => {}} />;
  }
  render(<Form />);
  return save;
}
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("un montant se lit comme on l'écrit au Québec, sans arrondi caché", () => {
  for (const [text, cents] of [
    ["12,50", 1250],
    ["12.5", 1250],
    ["12", 1200],
    [" 1 234,05 $ ", 123405],
    ["0,01", 1],
  ] as const)
    expect(readCents(text)).toBe(cents);
  for (const text of ["", "0", "0,00", "-5", "12,505", "12 US", "1e3", "douze", "12,5,0", "12345678"])
    expect(readCents(text)).toBeUndefined();
});

it("une dépense incomplète ne part pas, une dépense complète part en cents", () => {
  const save = open(expenseDraft("2026-12-20"));
  type(/Dépense/, " Taxi ");
  type(/Montant/, "douze");
  press("Ajouter");
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Écris un montant comme 12,50.");
  expect(document.activeElement).toBe(screen.getByLabelText(/Montant/));
  type(/Montant/, "12,50");
  expect(screen.queryByRole("alert")).toBeNull();
  press("Ajouter");
  expect(save).toHaveBeenCalledExactlyOnceWith({
    name: "add_expense",
    label: "Taxi",
    amount_cents: 1250,
    spent_on: "2026-12-20",
    category: "Autre",
  });
});

it("déplacer un rendez-vous garde sa durée, sauf demande contraire", () => {
  const item = {
    id,
    title: "Atelier",
    starts_at: "2026-12-21T19:00:00Z",
    ends_at: "2026-12-21T19:45:00Z",
    version: 3,
  };
  const save = open(eventDraft("2026-12-20", item));
  expect(screen.getByLabelText(/Début/)).toHaveProperty("value", "14:00");
  type(/Début/, "");
  type(/Début/, "23:30");
  expect(screen.getByLabelText(/Fin/)).toHaveProperty("value", "00:15");
  type(/Fin/, "23:50");
  type(/Début/, "09:00");
  press("Enregistrer");
  expect(save).toHaveBeenCalledExactlyOnceWith({
    name: "update_event",
    id,
    version: 3,
    title: "Atelier",
    date: "2026-12-21",
    start: "09:00",
    end: "09:20",
  });
});

it("un nouveau rendez-vous sans heure de fin dure trente minutes", () => {
  const save = open(eventDraft("2026-12-21"));
  type(/Titre/, "Café");
  type(/Début/, "23:45");
  press("Ajouter");
  expect(save.mock.calls[0][0]).toMatchObject({ date: "2026-12-21", start: "23:45", end: "00:15" });
});

it("chaque oubli dit quoi compléter, une date hors du calendrier est refusée", () => {
  const save = open(eventDraft("2026-12-21"));
  const reason = () => screen.getByRole("alert").textContent;
  press("Ajouter");
  expect(reason()).toBe("Écris un titre.");
  type(/Titre/, "Café");
  press("Ajouter");
  expect(reason()).toBe("Choisis l'heure de début.");
  type(/Début/, "10:00");
  type(/Fin/, "10:00");
  press("Ajouter");
  expect(reason()).toBe("La fin doit suivre le début.");
  type(/Fin/, "11:00");
  type(/Date/, "0226-12-21");
  press("Ajouter");
  expect(reason()).toBe("Choisis une année entre 2000 et 2100.");
  expect(save).not.toHaveBeenCalled();
});

it("la nuit du changement d'heure, la liste et la fiche disent la même fin", () => {
  // 14 mars 2027, de 1 h 30 à 3 h 30 : une seule heure passe, mais l'horloge avance de deux.
  const item = {
    id,
    title: "Veille",
    starts_at: "2027-03-14T06:30:00Z",
    ends_at: "2027-03-14T07:30:00Z",
    version: 1,
  };
  expect(toEntry(item)).toMatchObject({ start: 90, end: 210 });
  expect(eventDraft("2027-03-14", item)).toMatchObject({ start: "01:30", end: "03:30", length: 120 });
});

it("le texte d'une note garde ses retours de ligne et ses espaces", () => {
  const save = open(noteDraft());
  type(/Titre/, "Épicerie");
  type(/Texte/, "Pain\n\n  Lait <b>entier</b>\n");
  press("Ajouter");
  expect(save).toHaveBeenCalledExactlyOnceWith({
    name: "create_note",
    title: "Épicerie",
    body: "Pain\n\n  Lait <b>entier</b>\n",
  });
});

it("le fichier CSV ne laisse aucune formule s'exécuter", () => {
  const line = { id, version: 1, spent_on: "2026-12-20", category: "Autre", amount_cents: 1205 };
  const rows = toCsv([
    { ...line, label: 'Café "du coin"; terrasse' },
    { ...line, label: '=HYPERLINK("http://exemple.test")' },
  ]).split("\r\n");
  expect(rows[0]).toBe("\ufeffDate;Dépense;Catégorie;Montant (CAD)");
  expect(rows[1]).toBe('2026-12-20;"Café ""du coin""; terrasse";"Autre";12,05');
  expect(rows[2]).toContain(`"'=HYPERLINK(""http`);
});

it("les tâches datées passent devant, les tâches faites descendent", () => {
  const task = { version: 1, priority: "normal" as const, status: "pending" as const, due_date: null };
  const sorted = sortTasks([
    { ...task, id, title: "Faite", status: "done", due_date: "2026-01-01" },
    { ...task, id, title: "Sans date" },
    { ...task, id, title: "Janvier", due_date: "2027-01-05" },
    { ...task, id, title: "Retard", due_date: "2026-12-01" },
  ]);
  expect(sorted.map(({ title }) => title)).toEqual(["Retard", "Janvier", "Sans date", "Faite"]);
});
