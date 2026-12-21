import type { Kind, Period, Plan, Space } from "@nova/contracts";
import { inToronto } from "./french.ts";
import type { Item, Reading } from "./wording.ts";

/** Action prête pour PostgreSQL : la cible est un identifiant et une version. */
export type Action = { name: string; [field: string]: unknown };
/** L'état d'avant est la seule matière de l'annulation. */
export type Write = { action: Action; before?: Item };
/** La période à montrer, et la rubrique qui la montre. */
export type Span = {
  of: "tasks" | "events" | "expenses";
  from: string;
  until: string;
};
/** Ce qu'une réponse doit contenir pour compléter la demande. */
export type Wants = "amount" | "hour" | "date" | "name";

/** Une demande comprise, gardée le temps d'une précision. */
export type Draft = {
  plan: Plan;
  /** La demande d'origine. */
  said: string;
  /** La demande, suivie des réponses : les noms se cherchent partout. */
  text: string;
  /** Les réponses, rattachées à la seule action qui posait la question. */
  answers: Record<number, string[]>;
  /** Cibles déjà choisies à l'écran, par position dans le plan. */
  fixed: Record<number, string>;
  /** « Demain » garde son sens, même si la réponse arrive après minuit. */
  at: Date;
};
export type Scene = Omit<Draft, "plan" | "at"> & {
  today: string;
  now: number;
  space: Space;
  period: Period;
  /** Dernier élément touché, par nature. */
  last: Partial<Record<Kind, string>>;
  /** Ce que la question précédente gardait en tête, pour « et le mois passé ? ». */
  carry?: Asked;
};
/** Dernière question répondue : son sujet et sa période. */
export type Asked = Pick<Reading, "name" | "about" | "label" | "span">;

export type Resolution =
  | {
      kind: "ready";
      writes: Write[];
      steps: (string | Reading)[];
      view?: Span;
      /** Le seul élément montré : « décale-le » parlera de lui. */
      shown?: { kind: Kind; id: string };
    }
  | { kind: "target"; item: Item }
  | {
      kind: "choice";
      index: number;
      message: string;
      items: Item[];
    }
  /** `wants` absent : il faut reformuler, une simple valeur ne suffira pas. */
  | {
      kind: "ask";
      message: string;
      index: number;
      wants?: Wants;
      /** Ce que « oui » veut dire ici. */
      yes?: string;
    }
  | { kind: "refuse"; message: string };

/** Arrête la lecture d'une demande. Rien n'est écrit. */
export class Stop extends Error {
  constructor(readonly outcome: Resolution) {
    super();
  }
}
export const unclear = (
  message = "Je n'ai pas bien compris. Peux-tu reformuler ?",
) => new Stop({ kind: "ask", message, index: 0 });
export const refuse = (message: string) =>
  new Stop({ kind: "refuse", message });

export function itemsOf(kind: Kind, space: Space, period: Period): Item[] {
  switch (kind) {
    case "task":
      return space.tasks.map((item) => ({ kind, ...item }));
    case "note":
      return space.notes.map((item) => ({ kind, ...item }));
    case "expense":
      return period.expenses.map((item) => ({ kind, ...item }));
    case "event":
      return period.events.map((item) => ({ kind, ...item }));
  }
}
export function dateOf(item: Item) {
  switch (item.kind) {
    case "task":
      return item.due_date;
    case "expense":
      return item.spent_on;
    case "event":
      return inToronto(item.starts_at).date;
    default:
      return null;
  }
}
