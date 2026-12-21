import type { Kind, Plan } from "@nova/contracts";
import { amounts, days, hoursOf, inToronto, plain } from "./french.ts";
import { dateOf, itemsOf, type Resolution, type Scene } from "./scene.ts";
import {
  covers,
  isCommon,
  isDeterminer,
  isVerb,
  pointsBack,
  stems,
} from "./words.ts";
import { titleOf, type Item } from "./wording.ts";

// De quelle ligne parle la personne ? Un nom dit en entier suffit pour agir, un nom
// approchant devient une question, et un nom inconnu arrête tout.

export const everyKind = ["task", "note", "expense", "event"] as const;
const has = (text: string, part: string) => ` ${text} `.includes(` ${part} `);

/** Les titres prononcés. Le plus long gagne : « relire le devis » avant « devis ». */
export function named(said: string, items: Item[]) {
  const titles = [...new Set(items.map((item) => plain(titleOf(item))))].filter(
    (title) => title && has(said, title),
  );
  return titles.filter(
    (title) => !titles.some((other) => other !== title && has(other, title)),
  );
}

/** « Garage du voisin » n'est pas « Garage » : le nom dit continue après le titre. */
function goesOn(said: string, title: string) {
  const rest = ` ${said} `.split(` ${title} `)[1]?.trim().split(" ") ?? [];
  let next = 0;
  if (/^(?:a|au|aux|d|de|du|des|chez)$/.test(rest[0] ?? "")) next++;
  if (isDeterminer(rest[next] ?? "")) next++;
  const word = rest[next];
  return Boolean(word) && !isCommon(word) && !isVerb(word);
}

const same = (a: string[], b: string[]) => covers(a, b) && covers(b, a);
/** « La tâche », « mon rendez-vous » : aucun nom, seulement une nature. */
const nameless = (reference: string) =>
  plain(reference)
    .split(" ")
    .every((word) => isCommon(word) || isDeterminer(word));

/** Dates qui désignent la ligne : « mon taxi d'hier », « Devis du 19 ». */
function designated(text: string, today: string, every = false) {
  const found = [
    ...days(text, today, "future"),
    ...days(text, today, "past"),
  ].filter((day) => every || day.of);
  return found.map(({ date }) => date);
}

export type Found =
  | { item: Item }
  | { items: Item[] }
  /** Rien de ce nom, ou aucun élément récent. */
  | { none: true };

/**
 * Cherche une ligne par le nom que le modèle propose. `said` est le passage de la
 * demande, sans les textes dictés ; `removing` vaut pour une suppression, toujours
 * confirmée à l'écran : toute date, heure ou somme y désigne la ligne.
 */
export function find(
  { space, period, last, today }: Scene,
  kind: Kind,
  reference: string,
  said: string,
  options: { removing?: boolean; prefer?: (item: Item) => boolean } = {},
): Found {
  const { removing = false, prefer } = options;
  const items = itemsOf(kind, space, period);
  const text = plain(said);
  const dates = designated(said, today, removing);
  let wanted = plain(reference);
  if (reference === "@last" || nameless(reference)) {
    const titles = named(text, items);
    if (titles.length > 1) return { none: true };
    if (titles.length) wanted = titles[0];
    else {
      if (!pointsBack(said)) return { none: true };
      // « Déplace mon rendez-vous de demain » : la date suffit s'il n'y en a qu'un.
      const there = items.filter((item) => dates.includes(dateOf(item) ?? ""));
      if (dates.length)
        return there.length === 1
          ? { item: there[0] }
          : there.length
            ? { items: there }
            : { none: true };
      const item = items.find(({ id }) => id === last[kind]);
      return item ? { item } : { none: true };
    }
  } else {
    // Le modèle ajoute parfois un article ou une date au nom.
    const words = wanted.split(" ");
    const exact = items.some((item) => plain(titleOf(item)) === wanted);
    if (!exact) {
      while (words.length > 1 && (isDeterminer(words[0]) || isCommon(words[0])))
        words.shift();
      while (words.length > 1 && isCommon(words.at(-1)!)) words.pop();
      wanted = words.join(" ");
    }
    if (!has(text, wanted)) return { none: true };
    const whole = named(text, items).find((title) => has(title, wanted));
    if (whole) wanted = whole;
  }

  const mine = stems(wanted);
  const titled = items.filter((item) => plain(titleOf(item)) === wanted);
  const alike = items.filter((item) => same(stems(titleOf(item)), mine));
  const near = items.filter((item) => {
    const title = plain(titleOf(item));
    return has(title, wanted) || covers(stems(title), mine);
  });
  // « L'appel au garage » et « Appeler le garage » : les mêmes mots, une seule tâche.
  const sure = titled.length > 0 || (alike.length === 1 && mine.length > 1);
  let found = titled.length ? titled : alike.length ? alike : near;
  if (!found.length) return { none: true };
  let clear = sure && !goesOn(text, wanted);
  let elsewhere = false;
  const narrow = (test: (item: Item) => boolean) => {
    const kept = found.filter(test);
    if (found.length > 1 && kept.length) found = kept;
  };
  if (dates.length) {
    const kept = found.filter((item) => dates.includes(dateOf(item) ?? ""));
    if (kept.length) found = kept;
    else {
      // « Corrige mon taxi d'hier » alors qu'il n'y en a qu'un, ce matin. La date doit
      // suivre ce nom-là : « déplace X et donne-moi les rendez-vous de demain » va bien.
      const parts = text.split(/ (?:et|puis|pis|ensuite) /);
      const own = parts.find((part) => has(part, wanted)) ?? text;
      elsewhere =
        kind !== "note" && designated(own, today, removing).length > 0;
    }
  }
  if (prefer) narrow(prefer);
  if (removing) {
    const { cents } = amounts(said);
    const hours = hoursOf(said).times.map(({ at }) => at);
    narrow(
      (item) =>
        (item.kind === "expense" && cents.includes(item.amount_cents)) ||
        (item.kind === "event" &&
          hours.includes(inToronto(item.starts_at).time)),
    );
    // La question de suppression nomme la ligne : un seul nom proche suffit.
    if (found.length === 1 && !goesOn(text, wanted)) clear = true;
  }
  return clear && !elsewhere && found.length === 1
    ? { item: found[0] }
    : { items: found.slice(0, 5) };
}

const natures = new Set(
  "tache taches note notes depense depenses liste agenda rendez vous".split(
    " ",
  ),
);
const verbs =
  /^(?:(?:ok|nova|bon|euh|non|alors|finalement|s il te plait) )*(?:annule|supprime|efface|enleve|retire|decommande|ote)(?: moi)? /;
/**
 * « Enlève le taxi d'hier » : le verbe et un nom connu suffisent, même si le modèle
 * se trompe de rubrique ou comprend autre chose.
 */
export function removal(scene: Scene): Plan | undefined {
  const said = plain(scene.said);
  if (!verbs.test(said)) return;
  const rest = said.replace(verbs, "");
  const all = everyKind.map((kind) => ({
    kind,
    items: itemsOf(kind, scene.space, scene.period),
  }));
  const exact = all.flatMap(({ kind, items }) =>
    named(rest, items).map((reference) => ({ kind, reference })),
  );
  const plan = (kind: Kind, reference: string): Plan => ({
    decision: "confirmer",
    kind,
    reference,
  });
  if (exact.length === 1) {
    const [{ kind, reference }] = exact;
    // « Annule mon souper et celui de Paul » : un mot de plus, et le modèle tranche.
    const around = ` ${rest} `.replace(` ${reference} `, " ").trim().split(" ");
    const clear = around.every((word) => isCommon(word) || isDeterminer(word));
    return clear || !around[0] ? plan(kind, reference) : undefined;
  }
  // « Efface la note » : celle dont on vient de parler.
  const bare =
    /^(?:la|le|cette|ce|ma|mon) (?:derniere? )?(tache|note|depense|rendez vous)$/.exec(
      rest,
    );
  if (bare) {
    const what = { tache: "task", note: "note", depense: "expense" }[bare[1]];
    return plan((what as Kind | undefined) ?? "event", "@last");
  }
  const wanted = stems(rest, natures);
  if (exact.length || !wanted.length) return;
  const close = all.filter(({ items }) =>
    items.some((item) => covers(stems(titleOf(item)), wanted)),
  );
  if (close.length !== 1) return;
  const words = rest.split(" ");
  const telling = (word: string) =>
    stems(word).some((stem) => wanted.includes(stem));
  const first = words.findIndex(telling);
  const name = words.slice(first, words.findLastIndex(telling) + 1);
  return plan(close[0].kind, name.join(" "));
}

const completed =
  /^(?:(?:ok|nova|bon|voila|ca y est|euh) )*(?:(?:j ai|on a|je viens de) (?:deja |enfin |bien )?(?:(?:fini|termine|complete|regle) (?:de |d )?)?(?<what>.+)|(?:le|la|les|l|mon|ma|mes) (?<thing>.+?) (?:c )?(?:est|sont) (?:deja |enfin )?(?<state>[a-z]+))$/;
const achieved = new Set(
  (
    "fini finie finis finies termine terminee termines terminees fait faite faits faites complete " +
    "completee regle reglee rendu rendue deja enfin"
  ).split(" "),
);
/**
 * « J'ai sorti les poubelles », « l'entrée est pelletée » : une tâche ouverte qui dit
 * la même chose est terminée. Si elle y ressemble seulement, la personne choisit.
 */
export function finished({ said, space, period, fixed }: Scene) {
  const match = completed.exec(plain(said));
  if (!match || /\?\s*$/.test(said) || amounts(said).cents.length) return;
  if (match.groups!.what && !alreadyDone(said)) return;
  const open = itemsOf("task", space, period).filter(
    (item) => item.kind === "task" && item.status === "pending",
  );
  const { what, thing, state } = match.groups!;
  const told = stems(what ?? `${thing} ${state}`, achieved);
  if (!told.length) return;
  const exact = open.filter((item) => same(stems(titleOf(item)), told));
  const wide = open.filter((item) => covers(stems(titleOf(item)), told));
  const near = open.filter((item) => covers(told, stems(titleOf(item))));
  const items = [exact, wide, near].find((list) => list.length) ?? [];
  // « Le bac bleu, c'est fait » suffit pour « Sortir le bac bleu ».
  const sure = exact.length || (wide.length && told.length > 1);
  const item =
    items.find(({ id }) => id === fixed[0]) ??
    (items.length === 1 && sure ? items[0] : undefined);
  return items.length ? { item, items: items.slice(0, 5) } : undefined;
}
/** Un passé composé : la chose est faite, elle ne devient jamais une tâche à faire. */
export const alreadyDone = (text: string) =>
  /^(?:(?:ok|nova|bon|voila|ca y est|euh) )*(?:j ai|on a|je viens de) (?!(?:un|une|le|la|l|les|des|de|du|mes|mon|ma|besoin|envie|a|oublie|quelque|pas|plus|rien|rendez|\d+)\b)/.test(
    plain(text),
  );

/** « Enlève le lait de ma liste » : la ligne quitte la note, et l'annulation la rend. */
export function strike({ said, space }: Scene): Resolution | undefined {
  const found =
    /^(?:(?:ok|nova) )*(?:enleve|retire|efface|supprime|raye|barre) (?:(?:le|la|les|l|du|des) )?(.+?) (?:de|sur) (?:la|ma|notre) (?:liste|note)\b/.exec(
      plain(said),
    );
  if (!found) return;
  const places = space.notes.flatMap((note) => {
    const lines = note.body.split("\n");
    const at = lines.findIndex((line) => plain(line) === found[1]);
    return at < 0 ? [] : [{ note, lines, at }];
  });
  if (places.length !== 1) return;
  const [{ note, lines, at }] = places;
  const { id, version, title } = note;
  const body = lines.filter((_, index) => index !== at).join("\n");
  const action = { name: "update_note", id, version, body };
  return {
    kind: "ready",
    writes: [{ action, before: { kind: "note", ...note } }],
    steps: [`« ${lines[at]} » ne figure plus dans « ${title} ».`],
  };
}
