import type { Day } from "@/components/day-sheet";

/** Une journée fictive. Les heures sont en minutes depuis minuit. */
export const sample: Day = {
  events: [
    { id: "equipe", title: "Réunion d'équipe", start: 600, end: 660 },
    { id: "lea", title: "Café avec Léa", start: 870, end: 915 },
    { id: "yoga", title: "Cours de yoga", start: 1080, end: 1140 },
  ],
  tasks: [
    { id: "presentation", title: "Préparer la présentation", done: false },
    { id: "courses", title: "Faire les courses", done: false },
    { id: "rapport", title: "Envoyer le rapport", done: true },
  ],
  expenses: [
    { id: "cafe", label: "Café", cents: 500 },
    { id: "transport", label: "Transport", cents: 1250 },
    { id: "restaurant", label: "Restaurant", cents: 2500 },
  ],
  total: 4250,
  note: { title: "Idée de voyage", body: "Découvrir le parc de la Jacques-Cartier en automne." },
};
export const notes = [sample.note!, { title: "Liste de courses", body: "Pommes, pain, lait et café." }];
