import type { Intent, Kind, Plan } from "@nova/contracts";
import {
  amounts,
  days,
  digits,
  hoursOf,
  inToronto,
  loose,
  misdated,
  period,
  plain,
  valueWords,
} from "./french.ts";
import { dateOf, type Asked, type Draft, type Wants } from "./scene.ts";
import { priorityIn, statusIn } from "./words.ts";
import { hour, longDate, titleOf, weekdayOf, type Item } from "./wording.ts";

// Ce qui se comprend sans le modèle : annuler, répondre à une question, choisir une
// ligne, corriger la dernière action ou dire bonjour. Dans le doute, rien ne sort d'ici.

const set = (words: string) => new Set(words.split(" "));
const only = (text: string, allowed: (word: string) => boolean) =>
  digits(text)
    .split(/[^a-z0-9]+/)
    .every((word) => word.length < 2 || /\d/.test(word) || allowed(word));
const isValue = (word: string) => valueWords.has(word);

// Mots qui annoncent une nouvelle demande plutôt que la réponse à une question.
const order =
  /\b(?:ajoute|rajoute|cree|supprime|efface|enleve|retire|annule|montre|affiche|ouvre|va|passe|termine|planifie|deplace|corrige|change|modifie|marque|note|garde|retiens|laisse|reporte|remets|rappelle|cherche|trouve|donne|liste|lis|prends|combien|quels?|quelles?|active|renomme|enregistre|inscris|paie|paye|regle|appelle|envoie|commande|allume|mets (?:un|une|des|du|mon|ma|mes))\b/;
// « Est-ce que je suis libre ? » ou « J'ai payé... » ne complètent jamais une demande.
const apart =
  /^(?:et )?(?:est ce|qu est ce|c est quoi|quoi|ou|quand|comment|pourquoi|qui|ai je|suis je|j ai|je suis|je n ai|on a)\b/;
// « Le mois passé » n'a rien du verbe passer.
const gone =
  /\b(mois|an|(?:lun|mar|mercre|jeu|vendre|same)di|dimanche) passe\b/g;
const brief = (text: string) =>
  !order.test(plain(text).replace(gone, "$1")) &&
  plain(text).split(" ").length <= 12;
const isReply = (text: string) =>
  brief(text) && !apart.test(plain(text)) && !/\?\s*$/.test(text);

/** « Annule », « défais ça » : vide la demande en attente ou défait la dernière action. */
export const undoes = (text: string) =>
  /^(?:(?:ok|nova|non|finalement) )*(?:annule|defais)(?: (?:tout|ca|cela|tout ca|la demande|la derniere (?:action|demande|modification)|le dernier (?:ajout|changement)))?$/.test(
    plain(text),
  );
/** « Laisse tomber » : abandonne la question en cours, sans jamais défaire une écriture. */
export const leaves = (text: string) =>
  /^(?:(?:ok|nova|non|bon|finalement) )*(?:laisse (?:tomber|faire|ca)|oublie(?: (?:ca|cela))?|non|non merci|rien|rien du tout|aucune?|peu importe|tant pis)(?: (?:merci|finalement|nova))?$/.test(
    plain(text),
  );
export const agrees = (text: string) =>
  /^(?:(?:ok|nova|ben|bien) )*(?:oui|ouais|ok|d accord|exact|exactement|c est ca|parfait|vas y|confirme|correct)(?: (?:oui|c est ca|merci|nova|vas y|s il te plait))*$/.test(
    plain(text),
  );

const valued = (text: string, today: string) =>
  days(text, today).length > 0 ||
  misdated(text, today) ||
  hoursOf(text).times.length + hoursOf(text).durations.length > 0 ||
  dollars(text);
const dollars = (text: string) => {
  const { cents, broken, foreign } = amounts(text);
  return cents.length > 0 || broken || foreign;
};

/**
 * La réponse à une question : la valeur telle qu'elle sera lue, ou « name » quand un
 * nom était demandé. Une valeur entourée d'autres mots est une nouvelle demande, pour
 * ne rien écrire à partir d'une phrase mal rattachée.
 */
export function follows(
  text: string,
  today: string,
  wants: Wants,
): { value: string } | "name" | undefined {
  if (!isReply(text)) return;
  if (only(text, isValue)) {
    if (valued(text, today)) return { value: text };
    const said = digits(text).trim();
    const alone = /^(?:a |pour |c est )?(\d{1,2})$/.exec(said)?.[1];
    if (wants === "hour" && alone && Number(alone) < 24)
      return { value: alone + " h" };
    if (wants === "date" && alone && Number(alone) <= 31)
      return { value: "le " + alone };
    if (wants === "amount" && loose(text).length === 1) return { value: text };
    if (wants === "hour" && /\b(?:matin|apres midi|soir)\b/.test(plain(text)))
      return { value: text };
  }
  return wants === "name" && !valued(text, today) ? "name" : undefined;
}

const opening =
  /^(?:c['\u2019]est |c['\u2019]était )?(?:pour |chez |avec )?(?:le |la |les |l['\u2019]|un |une |du |de la |de l['\u2019]|des |mon |ma |mes )?/i;
/** « À quoi correspond la dépense ? », « Le taxi » : le nom complète la demande. */
export function complete({ plan }: Draft, index: number, text: string) {
  if (plan.decision !== "executer" || plan.actions.length > 1) return;
  const name = text
    .trim()
    .replace(/[.!]+$/, "")
    .replace(opening, "");
  if (!name) return;
  const actions = plan.actions.map((action, at): Intent => {
    if (at !== index) return action;
    switch (action.name) {
      case "add_expense":
        return { ...action, label: name };
      case "create_event":
        return { ...action, title: name };
      case "create_note":
        return { ...action, body: name };
      case "update_note":
        return { ...action, append: name };
      default:
        return action;
    }
  });
  return { ...plan, actions };
}

const ranks = ["premier", "deuxieme", "troisieme", "quatrieme", "cinquieme"];
const pointing = set(
  "celle celui ci tache note depense rendez vous evenement numero choix s il te plait merci oui " +
    "premiere deuxieme troisieme quatrieme cinquieme seconde second derniere dernier",
);
/** « Celle du 19 », « la deuxième », « celui de 14 h » : une seule cible, ou rien. */
export function pick(items: Item[], text: string, today: string) {
  if (!isReply(text)) return;
  if (items.length === 1 && agrees(text)) return items[0];
  const said = plain(text).replace(/\bseconde?\b/, "deuxieme");
  if (/\b(?:pas|ni|aucune?|sauf|autre)\b/.test(said)) return;
  const titles = items.map((item) => plain(titleOf(item)).split(" "));
  const inTitle = (word: string) =>
    titles.some((title) => title.includes(word));
  if (!only(said, (w) => isValue(w) || pointing.has(w) || inTitle(w))) return;

  const dates = [
    ...days(text, today, "future"),
    ...days(text, today, "past"),
  ].map(({ date }) => date);
  const { cents } = amounts(text);
  const times = hoursOf(text).times.map(({ at }) => at);
  const names = said
    .split(" ")
    .filter((word) => word.length > 2 && inTitle(word) && !isValue(word));
  // « Vendredi dernier », « le premier avril » : ces mots font partie de la date.
  const rank = dates.length
    ? -1
    : /\bderniere?\b/.test(said)
      ? items.length - 1
      : ranks.findIndex((word) => said.includes(word));
  const tests = [
    rank >= 0 && ((item: Item) => item === items[rank]),
    dates.length && ((item: Item) => dates.includes(dateOf(item) ?? "")),
    cents.length &&
      ((item: Item) =>
        item.kind === "expense" && cents.includes(item.amount_cents)),
    times.length &&
      ((item: Item) =>
        item.kind === "event" &&
        times.includes(inToronto(item.starts_at).time)),
    names.length &&
      ((item: Item) => {
        const title = plain(titleOf(item)).split(" ");
        return names.every((name) => title.includes(name));
      }),
  ].filter((test) => typeof test === "function");
  const found = items.filter((item) => tests.every((test) => test(item)));
  return tests.length && found.length === 1 ? found[0] : undefined;
}

/** « Et demain ? », « et en essence ? » : la dernière question, sur un autre sujet. */
export function again(
  asked: Asked | undefined,
  text: string,
  today: string,
): Plan | undefined {
  if (!asked || asked.name === "find_notes" || !brief(text)) return;
  const said = plain(text);
  const leads = /^(?:et|pis|puis|pour|non|plutot)\b/.test(said);
  if (!leads && !/\?\s*$/.test(text)) return;
  const plan: Plan = { decision: "executer", actions: [{ name: asked.name }] };
  if (only(text, (word) => isValue(word) || word === "pis" || word === "puis"))
    return days(text, today).length || period(text, today) ? plan : undefined;
  // Un autre sujet, en deux ou trois mots au plus : « et chez Maxi ? »
  const other =
    /^(?:et|pis|puis) (?:(?:en|pour|chez|au|aux|dans|de|d) )(?:(?:le|la|l|les) )?[a-z]+(?: [a-z]+)?$/;
  return asked.name === "sum_expenses" && other.test(said) && !apart.test(said)
    ? plan
    : undefined;
}

const frame = set(
  "corrige change mets remets passe reporte decale deplace repousse retarde recule avance devance " +
    "laisse faire ca la le lui cela ramene pousse nova ok sera sont elle il urgent urgente important " +
    "importante prioritaire priorite haute basse normale elevee fait faite fini finie termine terminee " +
    "coche regle reglee note",
);
const ordering =
  /^(?:(?:ok|nova) )*(?:efface|supprime|enleve|retire|termine|coche|c est (?:fait|fini|regle|urgent)|corrige|change|mets|remets|passe|reporte|decale|deplace|repousse|retarde|recule|avance|devance)\b/;
const starts =
  /^(?:(?:ok|nova|ah|oh|euh|mais|bon) )*(?:non|plutot|en fait|finalement|c est|c etait|disons|pardon|oups|erreur|attends|je voulais dire|je me suis trompe|elle est|fait|fini|termine|coche|corrige|change|mets|remets|passe|reporte|decale|deplace|repousse|retarde|recule|avance|devance)\b/;
/**
 * « C'était plutôt 42 $ », « décale-le d'une heure », « c'est fait » : le dernier
 * élément touché. Un seul mot inconnu, et la phrase va au modèle. Après une question
 * (`reading`), il faut un verbe : « non, hier » corrige la question, pas une dépense.
 */
export function amend(
  recent: Kind | undefined,
  text: string,
  today: string,
  reading = false,
): Plan | undefined {
  if (!recent) return;
  const said = plain(text);
  if (reading && !ordering.test(said)) return;
  const reference = "@last";
  if (
    /^(?:(?:ok|nova|non|finalement) )*(?:efface|supprime|enleve|retire)(?: (?:la|le|ca|cela))$/.test(
      said,
    )
  )
    return { decision: "confirmer", kind: recent, reference };
  const correcting = /\b(?:plutot|finalement)\b/.test(said);
  if (!starts.test(said) && !correcting) return;
  if (!only(text, (word) => isValue(word) || frame.has(word))) return;
  // « Le » désigne un rendez-vous, « la » une tâche ou une dépense.
  const it = /^(?:(?:ok|nova|non) )*[a-z]+ (le|la) (?!\d)/.exec(said)?.[1];
  if (it && !/^c /.test(said) && (it === "le") !== (recent === "event")) return;

  const direction = recent === "expense" ? "past" : "future";
  const date = days(text, today, direction)[0]?.date;
  const { times, durations } = hoursOf(text);
  const { cents } = amounts(text);
  const [bare, other] = cents.length ? [] : loose(text);
  const one = (action: Intent): Plan => ({
    decision: "executer",
    actions: [action],
  });
  switch (recent) {
    case "expense": {
      if (times.length || durations.length) return;
      const amount = cents[0] ?? (other ? undefined : bare?.cents);
      if (!amount && !date) return;
      return one({
        name: "update_expense",
        reference,
        ...(amount && { amount: amount / 100 }),
        ...(date && { date }),
      });
    }
    case "event":
      return (times.length || durations.length || date) && !cents.length
        ? one({ name: "move_event", reference })
        : undefined;
    case "task": {
      if (cents.length || times.length) return;
      const status = date ? undefined : statusIn(text);
      const priority = date ? undefined : priorityIn(text);
      if (date) return one({ name: "update_task", reference, due_date: date });
      if (priority) return one({ name: "update_task", reference, priority });
      return status && one({ name: "update_task", reference, status });
    }
  }
}

// « Acheter du lait », et non « souper chez maman », « loyer » ou « ajouter ».
const verbs =
  /^(?:\p{L}{2,}(?:er|ir)|(?:re|dé)?(?:faire|prendre|mettre|lire|dire|coudre|peindre|vendre|descendre)|rendre|écrire|inscrire|répondre|conduire|construire|suivre|éteindre|attendre|cuire|traduire)\s/iu;
const notDoing = set(
  "souper diner dejeuner gouter bruncher loyer papier panier cahier courrier calendrier escalier hier " +
    "premier dernier fevrier janvier hiver metier quartier dossier chantier atelier clavier collier foyer " +
    "cher leger etranger avoir savoir pouvoir vouloir voir noir soir miroir trottoir tiroir espoir devoir " +
    "plaisir loisir avenir desir cuir supprimer effacer annuler ajouter montrer ouvrir afficher noter",
);
const isDoing = (text: string) =>
  verbs.test(text + " ") && !notDoing.has(plain(text).split(" ")[0]);

const articles =
  /^(?:(?:et|puis|aussi) )?(?:du |de la |de l['\u2019]|des |un |une |le |la |les |l['\u2019]|d['\u2019]|de )?/i;
/**
 * « Ajoute du lait, du pain et des œufs à ma liste d'épicerie » : une ligne par
 * article. « Ajoute acheter des piles à ma liste » reste une tâche à faire.
 */
export function shopping(text: string): Plan | undefined {
  const said = text.trim().replace(/[\s.!]+$/, "");
  const found =
    /^(?:ok |nova,? |euh[,. ]*)*(?:r?ajoute|mets|inscris|note)(?:[, ]+euh)?[, ]+(?<items>.+?) (?:à|a|sur|dans) (?:ma|la|notre) (?<list>liste(?: (?:d['\u2019]|de |des |du )\p{L}+)?)$/iu.exec(
      said,
    ) ??
    /^(?:ok |nova,? )*(?:r?ajoute|mets|inscris|note) (?:à|a|sur|dans) (?:ma|la|notre) (?<list>liste(?: (?:d['\u2019]|de |des )\p{L}+)?)[,: ]+(?<items>.+)$/iu.exec(
      said,
    );
  if (!found) return;
  const { items, list } = found.groups!;
  if (/\bt[aâ]ches?\b/i.test(list) || /\b(?:tâche|note|et puis)\b/i.test(items))
    return;
  if (isDoing(items)) {
    if (/ et |,/.test(items)) return;
    return {
      decision: "executer",
      actions: [{ name: "create_task", title: items.slice(0, 300) }],
    };
  }
  const lines = items
    .split(/,| et | pis /i)
    .map((item) => item.trim().replace(articles, "").trim())
    .filter(Boolean)
    .map((item) => item.charAt(0).toLocaleUpperCase("fr-CA") + item.slice(1));
  if (!lines.length || lines.length > 20) return;
  return {
    decision: "executer",
    actions: [
      { name: "update_note", reference: list, append: lines.join("\n") },
    ],
  };
}

const infinitives: Record<string, string> = {
  fasse: "faire",
  aille: "aller",
  prenne: "prendre",
  mette: "mettre",
  rende: "rendre",
  finisse: "finir",
  sorte: "sortir",
  ecrive: "écrire",
  remplisse: "remplir",
  voie: "voir",
  paie: "payer",
  paye: "payer",
  envoie: "envoyer",
  appelle: "appeler",
  rappelle: "rappeler",
  achete: "acheter",
  amene: "amener",
  nettoie: "nettoyer",
  reponde: "répondre",
  aie: "avoir",
};
const reminder = (rest: string) =>
  `Rappelle-moi ${/^[aeiouyhâàéèêëîïôöûü]/i.test(rest) ? "d'" : "de "}${rest}`;
/**
 * « Faut que j'appelle le garage », « acheter du lait », « n'oublie pas... » : la même
 * demande, dite de la façon que le modèle comprend.
 */
export function everyday(text: string) {
  const said = text.trim().replace(/^(?:ok |nova,? |euh[,. ]+|bon[, ]+)+/i, "");
  const must =
    /^(?:il )?(?:faudrait|faut|va falloir)(?: (?:bien|ben|absolument|vraiment))? que j(?:e |['\u2019])(\p{L}+)(?= |$)/iu.exec(
      said,
    );
  if (must) {
    const verb = plain(must[1]);
    const whole =
      infinitives[verb] ??
      (/e$/.test(verb) ? must[1].replace(/e$/, "er") : undefined);
    if (whole) return reminder(whole + said.slice(must[0].length));
  }
  const need =
    /^(?:il faut|faut|je dois|j['\u2019]ai à|n['\u2019]oublie pas (?:de |d['\u2019])|pense à me rappeler (?:de |d['\u2019])|fais-moi penser (?:de |d['\u2019]|à )) ?(?=\p{L})/iu.exec(
      said,
    );
  if (need && isDoing(said.slice(need[0].length)))
    return reminder(said.slice(need[0].length));
  // « Rappelle-moi à 21 h de prendre mes pilules » : l'heure se dit mieux à la fin.
  const timed = /^rappelle[- ]moi (.+?) (de |d['\u2019])(?=\p{L})/iu.exec(said);
  if (timed && only(plain(timed[1]), isValue)) {
    const rest = said.slice(timed[0].length).replace(/[.!\s]+$/, "");
    return `Rappelle-moi ${timed[2]}${rest} ${timed[1]}`;
  }
  // « Ajoute acheter du pain demain » : une tâche, même sans le mot.
  const added = /^(?:r?ajoute|inscris)(?:[- ]moi)? /i.exec(said);
  if (added && isDoing(said.slice(added[0].length)))
    return reminder(said.slice(added[0].length));
  const date =
    /^n['\u2019]oublie pas (?:le |la |l['\u2019]|mon |ma |les |mes )(?=\p{L})/iu.exec(
      said,
    );
  if (date) return "Ajoute la tâche " + said.slice(date[0].length);
  // « Payé le stationnement 6 $ » : le début de la phrase est sous-entendu.
  if (/^(?:payé|dépensé|acheté) /i.test(said))
    return "J'ai " + said.charAt(0).toLocaleLowerCase("fr-CA") + said.slice(1);
  const keep = /^garde en tête (?:que |qu['\u2019])/i.exec(said);
  if (keep) return "Note que " + said.slice(keep[0].length);
  if (isDoing(said))
    return reminder(said.charAt(0).toLocaleLowerCase("fr-CA") + said.slice(1));
  return text;
}

/** Les petites phrases de tous les jours, sans faire attendre le modèle. */
export function courtesy(text: string, now: Date) {
  const said = plain(text).replace(/^(?:ok )?nova /, "");
  const { date, time } = inToronto(now);
  if (
    /^(?:(?:un gros |gros |un grand )?merci(?: (?:beaucoup|bien|ben|nova|mille fois|a toi))*|super|parfait|genial|excellent|c est beau)$/.test(
      said,
    )
  )
    return "Avec plaisir.";
  if (
    /^(?:bonjour|bonsoir|bon matin|salut|allo|coucou|hey)(?: nova)?(?: (?:(?:comment )?(?:ca|tu) (?:va|vas)(?: (?:bien|tu))?|comment tu vas))?$|^(?:comment )?(?:ca|tu) vas?(?: bien)?$/.test(
      said,
    )
  )
    return "Bonjour. Dis-moi ce que tu veux noter ou retrouver.";
  if (
    /^(?:quelle heure est il|il est quelle heure|c est quoi l heure)$/.test(
      said,
    )
  )
    return `Il est ${hour(time)}.`;
  if (
    /^(?:quel jour (?:sommes nous|on est|est on)|on est quel jour|on est le combien|quelle est la date|c est quoi la date)(?: aujourd hui)?$/.test(
      said,
    )
  )
    return `Nous sommes ${weekdayOf(date)}, le ${longDate(date)}.`;
  if (
    /^(?:aide|aide moi|que (?:peux|sais) tu faire|qu est ce que tu (?:peux|sais) faire|tu (?:peux|sais) faire quoi|tu fais quoi dans la vie|qui es tu|t es qui)$/.test(
      said,
    )
  )
    return "Je note tes tâches, tes idées, tes dépenses et tes rendez-vous, je les retrouve et je fais les totaux. Dis par exemple « J'ai payé 12,50 $ pour le taxi ».";
}
