import { commandText, type Section } from "@nova/contracts";

export const titles = {
  today: "Aujourd'hui",
  tasks: "Tâches",
  events: "Agenda",
  notes: "Notes",
  expenses: "Dépenses",
} satisfies Record<Section, string>;

const shortcuts: Record<string, Section> = {
  accueil: "today",
  "aujourd hui": "today",
  taches: "tasks",
  agenda: "events",
  calendrier: "events",
  notes: "notes",
  depenses: "expenses",
};

export function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .replace(/[^a-z0-9$]+/g, " ")
    .trim();
}

export type Preview = { text: string; feedback: string; target?: Section };
/** Parcours d'essai en mémoire, sans requête serveur ni mutation métier. */
export function previewCommand(value: string): Preview | undefined {
  const result = commandText.safeParse(value);
  if (!result.success) return;
  const text = result.data;
  const query = normalize(text).replace(/^(ok )?nova /, "");
  const key = query
    .replace(/^(ouvre|affiche|va (dans|sur|a)|montre moi) /, "")
    .replace(/^(mes|mon|les|l|la|le) /, "");
  if (Object.hasOwn(shortcuts, key)) {
    const target = shortcuts[key];
    return { text, feedback: `Aperçu de la rubrique « ${titles[target]} ».`, target };
  }
  if (
    /\b(douze|12) dollars et (cinquante|50) (sous|cents)\b/.test(query) ||
    /\b12[,.]50\s*(?:\$|dollars?\b)/i.test(text)
  ) {
    return { text, feedback: "Montant repéré : 12,50 $ CA. Aucune dépense enregistrée." };
  }
  if (/\bdemain a (18 ?h( ?00)?|dix huit heures)\b(?! \d)/.test(query)) {
    return { text, feedback: "Horaire repéré : demain à 18 h. Aucun rendez-vous créé." };
  }
  return {
    text,
    feedback: "Essai local terminé. Ta demande reste sur cet appareil. Aucune action exécutée.",
  };
}
