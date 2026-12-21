import type {
  Intent,
  Item,
  Kind,
  Period,
  Section,
  Space,
} from "@nova/contracts";
import { inToronto, plain, shiftDay } from "./french.ts";

// Toutes les phrases que NOVA dit après une demande.
export type { Item };
export type Records = {
  [K in Kind]: Omit<Extract<Item, { kind: K }>, "kind">;
};

const day = new Intl.DateTimeFormat("fr-CA", {
  dateStyle: "long",
  timeZone: "UTC",
});
const weekday = new Intl.DateTimeFormat("fr-CA", {
  weekday: "long",
  timeZone: "UTC",
});
const amount = new Intl.NumberFormat("fr-CA", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const at = (date: string) => new Date(date + "T00:00:00Z");
// Le premier du mois s'écrit « 1er ».
export const longDate = (date: string) =>
  day.format(at(date)).replace(/^1 /, "1er ");
const dayMonth = new Intl.DateTimeFormat("fr-CA", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const shortDate = (date: string) =>
  dayMonth.format(at(date)).replace(/^1 /, "1er ");
export const weekdayOf = (date: string) => weekday.format(at(date));
export const money = (cents: number) => amount.format(cents / 100) + " $";
export const hour = (time: string) => {
  const [hours, minutes] = time.split(":");
  return `${Number(hours)} h${minutes === "00" ? "" : " " + minutes}`;
};
export const slot = (item: { starts_at: string; ends_at: string }) =>
  `${hour(inToronto(item.starts_at).time)} à ${hour(inToronto(item.ends_at).time)}`;
export const several = (count: number, one: string, many = one + "s") =>
  `${count} ${count > 1 ? many : one}`;
export const list = (parts: string[]) =>
  parts.length < 2
    ? parts.join("")
    : parts.slice(0, -1).join(", ") + " et " + parts.at(-1);

/** Une longue liste s'entend mal : les premiers noms, puis leur nombre. */
export const short = (titles: string[]) =>
  titles.length > 5
    ? `${titles.slice(0, 4).join(", ")} et ${titles.length - 4} autres`
    : list(titles);

/** « demain » se lit mieux qu'une date. Plus loin, la date complète évite le doute. */
export function nameDay(date: string, today: string) {
  const near: Record<string, string> = {
    [shiftDay(today, -1)]: "hier",
    [today]: "aujourd'hui",
    [shiftDay(today, 1)]: "demain",
  };
  return near[date] ?? `le ${longDate(date)}`;
}

export const kinds: Record<Kind, { the: string; which: string; none: string }> =
  {
    task: {
      the: "la tâche",
      which: "De quelle tâche parles-tu ?",
      none: "Je ne trouve pas cette tâche. Aucune modification.",
    },
    note: {
      the: "la note",
      which: "De quelle note parles-tu ?",
      none: "Je ne trouve pas cette note. Aucune modification.",
    },
    expense: {
      the: "la dépense",
      which: "De quelle dépense parles-tu ?",
      none: "Je ne trouve pas cette dépense. Aucune modification.",
    },
    event: {
      the: "le rendez-vous",
      which: "De quel rendez-vous parles-tu ?",
      none: "Je ne trouve pas ce rendez-vous. Aucune modification.",
    },
  };

/** Une seule ligne ressemble : on la nomme, et « oui » suffit. */
export const whichOf = (kind: Kind, items: Item[]) =>
  items.length === 1
    ? `Parles-tu de « ${titleOf(items[0])} » ?`
    : kinds[kind].which;

export const titleOf = (item: Item) =>
  item.kind === "expense" ? item.label : item.title;

/** Ce qui distingue deux éléments du même nom dans la liste des choix. */
export function detailOf(item: Item) {
  switch (item.kind) {
    case "task":
      return item.due_date ? longDate(item.due_date) : "Sans échéance";
    case "note":
      return item.body.replace(/\s+/g, " ").slice(0, 80) || "Note vide";
    case "expense":
      return `${money(item.amount_cents)}, ${longDate(item.spent_on)}`;
    case "event":
      return `${longDate(inToronto(item.starts_at).date)}, ${slot(item)}`;
  }
}

const priorities = { high: "élevée", normal: "normale", low: "basse" };
export function taskChanges(
  action: Partial<
    Pick<Records["task"], "title" | "due_date" | "priority" | "status">
  >,
  title: string,
) {
  const parts: string[] = [];
  if (action.title && action.title !== title)
    parts.push(`« ${title} » devient « ${action.title} ».`);
  const name = `« ${action.title ?? title} »`;
  if (action.status)
    parts.push(
      `${name} est ${action.status === "done" ? "terminée" : "rouverte"}.`,
    );
  if (action.due_date)
    parts.push(`${name} est prévue pour le ${longDate(action.due_date)}.`);
  if (action.due_date === null) parts.push(`${name} n'a plus d'échéance.`);
  if (action.priority)
    parts.push(`${name} passe en priorité ${priorities[action.priority]}.`);
  return parts.join(" ") || `${name} est enregistrée.`;
}

export const destinations: Record<Section, string> = {
  today: "Voici ta journée.",
  tasks: "Voici tes tâches.",
  events: "Voici ton agenda.",
  notes: "Voici tes notes.",
  expenses: "Voici tes dépenses.",
};

export const theme = (value: "dark" | "light") =>
  `Mode ${value === "dark" ? "sombre" : "clair"} activé.`;

const questions = [
  "list_tasks",
  "list_events",
  "sum_expenses",
  "get_day",
  "find_notes",
] as const;
export type Question = (typeof questions)[number];
export type Reading = {
  name: Question;
  label: string;
  /** Absent quand la personne n'a nommé aucune période. */
  span?: { from: string; until: string };
  query?: string;
  /** Seules les dépenses de ce nom ou de cette catégorie comptent. */
  about?: string;
  /** Les tâches dont l'échéance est passée. */
  late?: boolean;
  /** La période est la journée même. */
  open?: boolean;
  /** « J'ai quoi demain ? » : les tâches prévues s'ajoutent aux rendez-vous. */
  due?: boolean;
};
export const isReading = (
  action: Intent,
): action is Extract<Intent, { name: Question }> =>
  (questions as readonly string[]).includes(action.name);

export const contains = (note: Records["note"], query: string) =>
  plain(`${note.title} ${note.body}`).includes(plain(query));

// « Restaurants » et « restaurant » désignent la même chose.
const singular = (text: string) =>
  ` ${plain(text)
    .split(" ")
    .map((word) => word.replace(/[sx]$/, ""))
    .join(" ")} `;
export const concerns = (
  { label, category }: Records["expense"],
  about: string,
) => [label, category].some((text) => singular(text).includes(singular(about)));

/** Une note demandée par son nom se lit à voix haute, jusqu'à une longueur raisonnable. */
function readNote({ title, body }: Records["note"]) {
  const text = body.replace(/\s+/g, " ").trim();
  if (!text || plain(text) === plain(title))
    return `Voici la note « ${title} ».`;
  const short = text.slice(0, 300).replace(/\s+\S*$/, "");
  return text.length > 300
    ? `Voici la note « ${title} » : ${short}... La suite est à l'écran.`
    : `Voici la note « ${title} » : ${text}`;
}

/** « Pour aujourd'hui », mais « depuis le 14 décembre » et « du 1er au 15 décembre ». */
export const over = (label: string) =>
  /^(?:depuis|du|de) /.test(label) ? label : "pour " + label;

/** Réponse à une question, toujours lue dans la base après les écritures du lot. */
export function answer(
  { name, label, span, query = "", open, late, about, due: both }: Reading,
  space: Space,
  period?: Pick<Period, "events" | "expenses" | "total_cents">,
) {
  const pending = space.tasks.filter((task) => task.status === "pending");
  const due = pending.filter(
    ({ due_date }) =>
      span && due_date && due_date >= span.from && due_date < span.until,
  );
  // Sur plusieurs jours, l'heure seule ne dit pas quand.
  const week = span && shiftDay(span.from, 7) >= span.until;
  const single = span && shiftDay(span.from, 1) >= span.until;
  const events = (period?.events ?? []).map((item) => {
    const { date } = inToronto(item.starts_at);
    const when = single
      ? ""
      : (week ? weekdayOf(date) : "le " + shortDate(date)) + ", ";
    return `${item.title} (${when}${slot(item)})`;
  });
  const total = money(period?.total_cents ?? 0);
  switch (name) {
    case "find_notes": {
      const found = space.notes.filter((note) => contains(note, query));
      if (!found.length) return `Aucune note ne contient « ${query} ».`;
      const asked = found.filter((note) => plain(note.title) === plain(query));
      if (asked.length === 1) return readNote(asked[0]);
      if (asked.length) return `Tu as ${asked.length} notes « ${query} ».`;
      const titles = list(found.slice(0, 3).map((note) => `« ${note.title} »`));
      return found.length > 3
        ? `${found.length} notes contiennent « ${query} », dont ${titles}.`
        : `« ${query} » se trouve dans ${titles}.`;
    }
    case "sum_expenses": {
      if (about) {
        const lines = (period?.expenses ?? []).filter((item) =>
          concerns(item, about),
        );
        const cents = lines.reduce((sum, item) => sum + item.amount_cents, 0);
        return lines.length
          ? `Total « ${about} » ${over(label)} : ${money(cents)}.`
          : `Aucune dépense « ${about} » ${over(label)}.`;
      }
      return `Total ${over(label)} : ${total}.`;
    }
    case "list_events": {
      const tasks = due.map((task) => task.title);
      if (both && tasks.length && !events.length)
        return `Aucun rendez-vous ${over(label)}. À faire : ${short(tasks)}.`;
      const also = both && tasks.length ? ` À faire : ${short(tasks)}.` : "";
      if (!events.length)
        return both
          ? `Rien de prévu ${over(label)}.`
          : `Aucun rendez-vous ${over(label)}.`;
      return (
        (events.length > 4
          ? `${events.length} rendez-vous ${over(label)}, dont ${list(events.slice(0, 3))}.`
          : `Rendez-vous ${over(label)} : ${list(events)}.`) + also
      );
    }
    case "list_tasks": {
      if (!span)
        return pending.length
          ? `Tu as ${several(pending.length, "tâche")} à faire.`
          : "Tu n'as aucune tâche à faire.";
      const titles = due.map((task) => task.title);
      // « Que dois-je faire aujourd'hui ? » : ce qui est en retard compte aussi.
      const missed = open
        ? pending.filter(({ due_date }) => due_date && due_date < span.from)
        : [];
      const behind = missed.length
        ? ` En retard : ${short(missed.map((task) => task.title))}.`
        : "";
      if (late)
        return titles.length
          ? `En retard : ${list(titles.slice(0, 5))}.`
          : "Aucune tâche n'est en retard.";
      if (!titles.length)
        return `Aucune tâche ouverte ${over(label)}.${behind}`;
      return (
        (titles.length > 5
          ? `${titles.length} tâches ${over(label)}, dont ${list(titles.slice(0, 4))}.`
          : `À faire ${over(label)} : ${list(titles)}.`) + behind
      );
    }
    case "get_day":
      return (
        `${label[0].toUpperCase() + label.slice(1)} : ` +
        `${several((open ? pending : due).length, "tâche")} à faire, ` +
        `${several(events.length, "rendez-vous", "rendez-vous")} et ` +
        `${total} de dépenses.`
      );
  }
}
