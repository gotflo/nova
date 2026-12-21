import type { Intent } from "@nova/contracts";
import {
  amounts,
  digits,
  hoursOf,
  plain,
  unitPrice,
  verbatim,
} from "./french.ts";
import { unclear } from "./scene.ts";
import { isDeterminer } from "./words.ts";
import { list } from "./wording.ts";

// Une demande peut contenir trois actions. Ce module réunit celles qui n'en font
// qu'une, puis rend à chacune le passage de la phrase qui la concerne.

export type Of<N extends Intent["name"]> = Extract<Intent, { name: N }>;
export const creations = [
  "create_task",
  "create_note",
  "add_expense",
  "create_event",
];
const nameIn = (action: Intent) =>
  action.name === "add_expense"
    ? action.label
    : "title" in action
      ? action.title
      : undefined;

const between =
  "(?:(?:et|pis|puis|ou|a|au|aux|de|d|du|des|en|le|la|l|les|chez|pour|un|une|mon|ma|mes) )*";
/** « 60 $ d'essence et de lave-auto » : un seul montant, donc une seule dépense. */
function together(actions: Intent[], said: string): Intent[] {
  const labels = actions.flatMap((action) =>
    action.name === "add_expense" && action.label ? [action.label] : [],
  );
  if (labels.length < 2 || labels.length !== actions.length) return actions;
  // « 3 cafés à 4 $ chacun » : le modèle en fait parfois trois dépenses.
  if (unitPrice(said)) return [actions[0]];
  const side = new RegExp(labels.map(plain).join(" " + between));
  if (amounts(said).cents.length !== 1 || !side.test(plain(said)))
    return actions;
  return [{ ...actions[0], label: list(labels) } as Of<"add_expense">];
}

/** Une ligne créée puis précisée dans la même phrase ne fait qu'une seule écriture. */
export function merge(actions: Intent[], said: string) {
  const merged: Intent[] = [];
  const text = plain(said);
  for (const action of together(actions, said)) {
    const name = nameIn(action);
    // Le modèle répète parfois une action dite une seule fois.
    if (
      name &&
      creations.includes(action.name) &&
      text.split(plain(name)).length <= 2 &&
      merged.some(
        (item) =>
          item.name === action.name &&
          plain(nameIn(item) ?? "") === plain(name),
      )
    )
      continue;

    const about = (item: Intent | undefined) =>
      item !== undefined &&
      "reference" in action &&
      (action.reference === "@last" ||
        plain(action.reference) === plain(nameIn(item) ?? ""));
    if (action.name === "update_task") {
      const created = merged.findLast((item) => item.name === "create_task");
      if (created?.name === "create_task" && about(created)) {
        const { due_date, priority, status, title } = action;
        if (status || title) throw unclear();
        if (due_date) created.due_date = due_date;
        if (priority) created.priority = priority;
        continue;
      }
    }
    if (action.name === "update_note") {
      const created = merged.findLast((item) => item.name === "create_note");
      if (created?.name === "create_note" && about(created)) {
        if (action.title) throw unclear();
        created.body = [created.body, action.append ?? action.body]
          .filter(Boolean)
          .join("\n");
        continue;
      }
    }

    const before = merged.at(-1);
    const again =
      before !== undefined &&
      "reference" in before &&
      "reference" in action &&
      plain(action.reference) === plain(before.reference);
    // « Ajoute lait, pain et beurre à ma liste » : une ligne par article, une écriture.
    if (
      again &&
      action.name === "update_note" &&
      before.name === "update_note" &&
      action.append &&
      before.append &&
      !(action.title || action.body || before.title || before.body)
    )
      before.append += "\n" + action.append;
    // « Reporte Devis à demain et mets-le en priorité » : un seul changement.
    else if (
      again &&
      action.name === "update_task" &&
      before.name === "update_task" &&
      !Object.keys(action).some(
        (field) => !/^(?:name|reference)$/.test(field) && field in before,
      )
    )
      Object.assign(before, { ...action, reference: before.reference });
    else merged.push({ ...action });
  }
  return merged;
}

const trailing = [
  /[\s,]+(?:tou(?:s|tes) les|chaque)\s.*$/i,
  /(?<!(?:^|\s)(?:d[eu]|le|chaque))[\s,]+(?:aujourd['\u2019]hui|après-demain|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)$/i,
];
/** « Planifie Bilan vendredi » : le jour va à l'agenda, pas dans le titre. */
export function untitle(action: Intent, text: string): Intent {
  if (action.name !== "create_event" && action.name !== "create_task")
    return action;
  const title = action.title?.trim();
  if (!title || text.includes(`« ${title} »`)) return action;
  const short = trailing.reduce((rest, end) => rest.replace(end, ""), title);
  const kept = short || title;
  return { ...action, title: verbatim(text, kept) ? kept : spoken(text, kept) };
}
/** « Prendre les pilules » pour « prendre mes pilules » : seuls les petits mots changent. */
function spoken(text: string, title: string) {
  const words = plain(text).split(" ");
  const wanted = plain(title)
    .split(" ")
    .filter((word) => !isDeterminer(word));
  for (const start of words.keys()) {
    let at = start;
    const follows = wanted.every((word, index) => {
      while (index && isDeterminer(words[at])) at++;
      return words[at++] === word;
    });
    if (wanted.length && follows)
      return verbatim(text, words.slice(start, at).join(" ")) ?? title;
  }
  return title;
}

/** Un verbe ou une question ouvre une autre action que celle qui précède. */
export const opening =
  /\b(?:montre|donne|dis|liste|affiche|ouvre|va|passe|calcule|recalcule|cherche|combien|quels?|quelles?|retourne|ajoute|rajoute|cree|planifie|termine|corrige|deplace|rappelle|note|reporte|supprime|efface)\b/;

const letters = "abc";
/** Chaque nom devient un repère, pour suivre l'action dans la phrase. */
export const marker = (index: number) => ` repere${letters[index]} `;
export const marks = (text: string) =>
  [...text.matchAll(/repere([abc])/g)].map(([, letter]) =>
    letters.indexOf(letter),
  );
const joint =
  /\b(et puis|puis|pis|ensuite|ainsi qu[e ]?|plus(?! tard| tot)|avec|et(?! (?:quart|demie?|\d+ ?(?:sous?|cents?|h|heures?))\b))\b/;
const isJoint = new RegExp(`^(?:${joint.source})?$`);
/**
 * Découpe un lot en passages, un par action : « Atelier demain à 9 h, ajoute la
 * tâche Devis pour lundi ». Un passage qui nomme deux actions ne sert pas.
 */
export function clauses(marked: string, count: number) {
  const found: (string | undefined)[] = Array(count).fill(undefined);
  const parts = marked
    .split(/[,;.!?:]\s+|\n/)
    .flatMap((part) => ["", ...digits(part).split(joint)]);
  let current: number | undefined;
  let link = " ";
  for (const part of parts) {
    if (isJoint.test(part.trim())) {
      link = ` ${part.trim()} `;
      continue;
    }
    const named = [...new Set(marks(part))];
    if (named.length > 1) current = undefined;
    else if (named.length) {
      current = named[0];
      found[current] = `${found[current] ?? ""} ${part}`;
    } else if (opening.test(part)) current = undefined;
    else if (current !== undefined) found[current] += link + part;
  }
  return found;
}

/** Comment lire une sorte de valeur, en compter les mentions et en isoler une. */
export type Reader<T> = {
  of: string[];
  read: (text: string) => T;
  count: (value: T) => number;
  nth: (value: T, rank: number) => T;
  /** Plus d'une valeur dans le même passage : le découpage ne tient pas. */
  crowded: (value: T) => boolean;
};
const spending = ["add_expense", "update_expense"];
const meeting = ["create_event", "move_event"];
export const dated = ["create_task", "update_task", ...spending, ...meeting];

export const dollars: Reader<ReturnType<typeof amounts>> = {
  of: spending,
  read: amounts,
  count: ({ cents, broken, foreign }) =>
    cents.length || Number(broken || foreign),
  nth: (value, rank) => ({
    ...value,
    cents: value.cents.slice(rank, rank + 1),
  }),
  crowded: ({ cents }) => cents.length > 1,
};
export type Hours = ReturnType<typeof hoursOf>;
export const clocks: Reader<Hours> = {
  of: meeting,
  read: hoursOf,
  count: ({ times, durations }) => times.length || durations.length,
  nth: (value, rank) => ({
    ...value,
    times: value.times.slice(rank, rank + 1),
  }),
  crowded: ({ times, range }) => times.length > 1 && !range,
};

export const later = (at: string) =>
  `${Number(at.slice(0, 2)) + 12}${at.slice(2)}`;
/** « 14 h » ou « de l'après-midi » règle l'heure douteuse et garde la fin ou la durée. */
export function settle(before: Hours, text: string, ending: boolean): Hours {
  const given = hoursOf(text);
  const half = /\b(matin|apres midi|soir)\b/.exec(plain(text))?.[1];
  if (!given.times.length && !given.durations.length)
    return half
      ? {
          ...before,
          times: before.times.map(({ at, vague }) => ({
            at: vague && half !== "matin" ? later(at) : at,
            vague: false,
          })),
        }
      : before;
  const { durations } = given.durations.length ? given : before;
  if (!given.times.length) return { ...before, durations };
  if (given.times.length > 1 || !before.times.length)
    return { ...given, durations };
  const [time] = given.times;
  const doubt = before.times.findIndex(({ vague }) => vague);
  if (doubt < 0 && ending && before.times.length === 1)
    return { ...before, times: [...before.times, time], range: true };
  const at = Math.max(doubt, 0);
  const times = before.times.map((old, index) => (index === at ? time : old));
  const [start, end] = times;
  // « De 1 h à 3 h », puis « 13 h » : la fin suit le début.
  if (at === 0 && end?.vague && later(end.at) > start.at)
    times[1] = { at: later(end.at), vague: false };
  else if (at === 0 && end && end.at <= start.at) times.pop();
  return { ...before, durations, times, range: times.length > 1 };
}
