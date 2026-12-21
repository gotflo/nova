import { plain } from "../src/french.ts";
import type { Planner } from "../src/ollama.ts";

const one = (...actions: object[]) => ({ decision: "executer", actions });
const open = (target: string) => ({ name: "navigate", target });

/** Plans fixes pour la recette du navigateur. Les essais réels d'Ollama sont à part. */
const plans: Record<string, object> = {
  "ouvre les notes": one(open("notes")),
  "ouvre mes notes": one(open("notes")),
  "passe en mode sombre et retourne a l accueil": one(
    { name: "set_theme", theme: "dark" },
    open("today"),
  ),
  "marque relire le devis comme terminee": one({
    name: "update_task",
    reference: "Relire le devis",
    status: "done",
  }),
  "supprime la tache relire le devis": {
    decision: "confirmer",
    reference: "Relire le devis",
  },
  "cree la tache preparer la demo": one({
    name: "create_task",
    title: "Préparer la démo",
  }),
  "donne lui une priorite elevee": one({
    name: "update_task",
    reference: "@last",
    priority: "high",
  }),
  "termine la tache devis": one({
    name: "update_task",
    reference: "Devis",
    status: "done",
  }),
  "modifie la derniere note": { decision: "refuser" },
  "ajoute 12 50 pour le taxi et ouvre mes depenses": one(
    { name: "add_expense", label: "taxi", amount: 12.5 },
    open("expenses"),
  ),
  "corrige la a 10": one({
    name: "update_expense",
    reference: "@last",
    amount: 10,
  }),
  "planifie atelier demain a 9 h": one({
    name: "create_event",
    title: "Atelier",
    start: "09:00",
  }),
  "decale le d une heure plus tard": one({
    name: "move_event",
    reference: "@last",
  }),
  "planifie appel demain a 10 h": one({
    name: "create_event",
    title: "Appel",
    start: "10:00",
  }),
  "montre mes rendez vous de la semaine": one({ name: "list_events" }),
  "combien j ai depense ce mois ci": one({ name: "sum_expenses" }),
  "prends une note la cle est chez marc": one({
    name: "create_note",
    body: "la clé est chez Marc",
  }),
  "cherche marc dans mes notes": one({ name: "find_notes", query: "Marc" }),
};
export const planner: Planner = async ({ text }) =>
  plans[plain(text)] ?? { decision: "preciser" };
