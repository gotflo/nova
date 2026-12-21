// Lecture des montants, des dates et des heures dits en français.
// Le modèle propose une valeur, ces règles vérifient qu'elle a vraiment été prononcée.

export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const units: Record<string, number> = {
  zero: 0,
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
};
const tens: Record<string, number> = {
  vingt: 20,
  trente: 30,
  quarante: 40,
  cinquante: 50,
  soixante: 60,
};

/** Lit un nombre de 0 à 99 à partir du mot i. Renvoie la valeur et le mot suivant. */
function small(words: string[], i: number): [number, number] | undefined {
  const word = words[i];
  let base: number;
  let next = i + 1;
  if (word === "quatre" && /^vingts?$/.test(words[i + 1] ?? "")) {
    base = 80;
    next = i + 2;
  } else if (word in tens) base = tens[word];
  else if (word in units) {
    const teen = units[words[i + 1]];
    if (word === "dix" && teen >= 7 && teen <= 9) return [10 + teen, i + 2];
    return [units[word], i + 1];
  } else return;
  const joined = words[next] === "et" ? next + 1 : next;
  const unit = units[words[joined]];
  const long = base === 60 || base === 80;
  if (unit === undefined || unit === 0 || (!long && unit > 9))
    return [base, next];
  // « vingt et un » et « soixante et onze » sont les seules formes avec « et ».
  if (joined !== next && unit !== 1 && unit !== 11) return [base, next];
  if (unit === 10 && long) {
    const teen = units[words[joined + 1]];
    if (teen >= 7 && teen <= 9) return [base + 10 + teen, joined + 2];
  }
  return [base + unit, joined + 1];
}

/** « Quinze cents dollars » compte des centaines, « quinze cents » compte des sous. */
const counted = (words: string[], at: number) =>
  /^(?:dollars?|piastres?|piasses?|\$)$/.test(words[at] ?? "") ||
  small(words, at) !== undefined;

function number(words: string[], i: number): [number, number] | undefined {
  let total = 0;
  let next = i;
  const block = (): number | undefined => {
    let value = 0;
    const first = small(words, next);
    const hundred = (at: number) =>
      /^cents?$/.test(words[at] ?? "") &&
      // « deux dollars deux cents » parle de sous, pas de centaines.
      !/^(dollars?|piastres?|piasses?|\$|et)$/.test(words[next - 1] ?? "");
    if (hundred(next) && words[next] === "cent") {
      value = 100;
      next++;
    } else if (
      first &&
      hundred(first[1]) &&
      ((first[0] > 1 && first[0] < 10) ||
        (first[0] > 10 && first[0] % 10 > 0 && counted(words, first[1] + 1)))
    ) {
      value = first[0] * 100;
      next = first[1] + 1;
    } else if (first) {
      next = first[1];
      return first[0];
    } else return;
    const rest = small(words, next);
    if (rest) {
      value += rest[0];
      next = rest[1];
    }
    return value;
  };
  const first = words[next] === "mille" ? 1 : block();
  if (first === undefined) return;
  total = first;
  if (words[next] === "mille") {
    next++;
    total = first * 1000 + (block() ?? 0);
  }
  return [total, next];
}

/** Texte en minuscules, sans accent, où les nombres en lettres deviennent des chiffres. */
export function digits(text: string) {
  const words = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/(?<=[a-z])[-'\u2019](?=[a-z])/g, " ")
    .replace(/([$\u20ac\u00a3\u00a5])/g, " $1 ")
    .replace(/%/g, " pourcent ")
    // « 1,250.50 » et « 1.250,50 » : le premier signe sépare les milliers.
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?=\.\d{2}(?!\d))/g, (all) =>
      all.replaceAll(",", ""),
    )
    .replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+(?=,\d{2}(?!\d))/g, (all) =>
      all.replaceAll(".", ""),
    )
    .replace(/(?<=\$ +)\d{1,3}(?:,\d{3})+(?![\d.,])/g, (all) =>
      all.replaceAll(",", ""),
    )
    .replace(/[^a-z0-9$\u20ac\u00a3\u00a5.,:/-]+/g, " ")
    .replace(/[.,:](?!\d)/g, " ")
    .replace(/(?<!\d)[.,:]/g, " ")
    .replace(
      // « Le 12 450 $ de loyer » : le 12 est un jour, pas douze mille.
      /(?<!\d)(?<!\b(?:le|du|au) )(\d{1,3})((?: \d{3})+)(?= ?(?:\$|[.,]\d|dollars?))/g,
      (all) => all.replaceAll(" ", ""),
    )
    .split(" ")
    .filter(Boolean);
  const result: string[] = [];
  for (let i = 0; i < words.length; ) {
    const read = number(words, i);
    if (read) {
      result.push(String(read[0]));
      i = read[1];
    } else result.push(words[i++]);
  }
  return result
    .join(" ")
    .replace(/\b(\d+) (?:virgule|point) (?:(0) )?(\d+)\b/g, "$1,$2$3");
}

// Ce qui peut suivre un nombre sans en faire une quantité de quelque chose.
const follow =
  "(?=$| (?:a|au|aux|avant|avec|aujourd|c|ce|cet|cette|chez|comme|d|dans|de|des|du|en|est|et|etait|" +
  "finalement|hier|il|j|l|la|le|les|ma|mais|mes|mon|merci|par|pis|plus|plutot|pour|puis|qui|s|stp|" +
  "sur|svp|tantot|repere[abc])\\b)";
const dollar =
  "(?:\\$|dollars?|piastres?|piasses?)(?: canadiens?)?(?: ca(?:d)?\\b)?";
const foreign =
  /(?:\$|dollars?) ?(?:us|usd|americains?|australiens?|des etats unis)\b|\bus ?\$|\busd\b|[\u20ac\u00a3\u00a5]|\beuros?\b|\blivres? sterling\b|\byens?\b|\bfrancs?\b|\bpesos?\b|\bbitcoins?\b/;

/** Montants prononcés, en cents canadiens et dans l'ordre. */
export function amounts(text: string) {
  // « $12.50 » arrive parfois d'une transcription à l'anglaise.
  const said = digits(text).replace(
    /(?<!\d )\$ (\d+(?:[.,]\d+)?)(?! ?\$)/g,
    "$1 $$",
  );
  const cents: number[] = [];
  let broken = false;
  const pattern = new RegExp(
    `(-|moins )? ?(?<![\\d.,:])(\\d+)(?:[.,](\\d+))? ?(?:${dollar}` +
      `(?: (?:et )?(\\d{1,2}) ?(?:sous?|cents?|cennes?|\\u00a2)\\b| et (demie?|quart)\\b| (?:et )?(\\d{1,2})(?! ?\\$)(?! ?(?:dollars?|piastres?|piasses?|h|heures?|[a-z]*(?:vier|vrier|mars|avril|mai|juin|juillet|aout|bre))\\b)(?![\\d.,:/-]))?` +
      `|(sous?|cents?|cennes?)\\b)`,
    "g",
  );
  const attached = new RegExp("^" + follow);
  // « Cinq ou six dollars », « entre 10 et 20 $ » : aucun des deux n'est sûr.
  const wavering = /(?:\d+ ou|\bentre \d+(?:[.,]\d+)? et) ?$/;
  for (const match of said.matchAll(pattern)) {
    const [all, minus, whole, decimals = "", withUnit, half, alone, small] =
      match;
    // « Douze piastres et demie » se dit encore.
    const spoken = half && (half === "quart" ? 25 : 50);
    const value = small
      ? Number(whole)
      : Number(whole) * 100 +
        Number(decimals.padEnd(2, "0").slice(0, 2)) +
        Number(withUnit ?? spoken ?? alone ?? 0);
    // « 20 $ 12 beignes » : ces douze-là ne sont peut-être pas des sous.
    const tied = attached.test(said.slice(match.index + all.length));
    const exact =
      !minus &&
      !wavering.test(said.slice(0, match.index)) &&
      decimals.length <= 2 &&
      !(small && decimals) &&
      !(decimals && (withUnit ?? spoken ?? alone)) &&
      !(alone && (!tied || alone.length === 1));
    if (!exact || value <= 0 || value > 999_999_999) broken = true;
    else cents.push(value);
  }
  return { cents, broken, foreign: foreign.test(said) };
}

/**
 * Un nombre sans unité peut être un montant : « 12,50 pour le taxi », « corrige à 75 ».
 * Seuls les sous écrits (`exact`) se suffisent, un entier doit être confirmé autrement.
 */
export function loose(text: string) {
  const said = digits(text).replace(
    new RegExp(`(?<![\\d.,:/-])(\\d+) et (\\d{2})${follow}`, "g"),
    "$1,$2",
  );
  const pattern = new RegExp(
    "(?<![\\d.,:/-]|\\b(?:le|au|du|h|heures?) |\\dh)(\\d+)" +
      `(?:[.,](\\d{2})(?![\\d.,:/-])(?! ?(?:h|heures?|km|kg|pourcent)\\b)|${follow})`,
    "g",
  );
  return [...said.matchAll(pattern)]
    .map(([, whole, decimals]) => ({
      cents: Number(whole) * 100 + Number(decimals ?? 0),
      exact: decimals !== undefined,
    }))
    .filter(({ cents }) => cents > 0 && cents <= 999_999_999);
}

/** « 3 cafés à 4 $ chacun » : le prix d'un seul, pas le total de la dépense. */
export function unitPrice(text: string) {
  const said = digits(text);
  if (/\b(?:en tout|au total|total)\b/.test(said)) return;
  const each = /\b(?:chaque|chacune?s?|l unite|la piece|par personne)\b/;
  const found =
    /(?<![\d.,:/$-])(?<![\d$] )\b(\d{1,3}) (?!(?:dollars?|piastres?|piasses?|sous?|cents?|cennes?|h|heures?|minutes?|jours?|semaines?|mois|ans?|fois|et|a)\b)((?:[a-z]+ ){1,5})(?:a|de) (\d+)(?:[.,](\d{1,2}))? ?(?:\$|dollars?|piastres?|piasses?)/.exec(
      said,
    );
  const count = Number(found?.[1] ?? 0);
  const times =
    /\b(\d{1,3}) fois (\d+)(?:[.,](\d{1,2}))? ?(?:\$|dollars?|piastres?|piasses?)/.exec(
      said,
    );
  if (times)
    return {
      count: Number(times[1]),
      cents: Number(times[2]) * 100 + Number((times[3] ?? "").padEnd(2, "0")),
    };
  if (found && count > 1)
    return {
      count,
      cents: Number(found[3]) * 100 + Number((found[4] ?? "").padEnd(2, "0")),
    };
  if (each.test(said)) return { count: 0, cents: 0 };
}

const months = [
  "janvier",
  "fevrier",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "aout",
  "septembre",
  "octobre",
  "novembre",
  "decembre",
];
const weekdays = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
];

const utc = (date: string) => new Date(date + "T00:00:00Z");
const iso = (date: Date) => date.toISOString().slice(0, 10);
export function shiftDay(date: string, count: number) {
  const value = utc(date);
  value.setUTCDate(value.getUTCDate() + count);
  return iso(value);
}
function shiftMonth(date: string, count: number) {
  const value = utc(date);
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + count);
  const last = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0),
  ).getUTCDate();
  value.setUTCDate(Math.min(day, last));
  return iso(value);
}
function civil(year: number, month: number, day: number) {
  const value = new Date(Date.UTC(year, month, day));
  return value.getUTCMonth() === month && value.getUTCDate() === day
    ? iso(value)
    : undefined;
}

export type Day = {
  date: string;
  between?: string[];
  /** « Mon taxi d'hier » : la date désigne l'élément, elle n'en donne pas une nouvelle. */
  of?: boolean;
  /** « Demain ou lundi » : la personne hésite. */
  or?: boolean;
};
const week = weekdays.join("|");
const month = months.join("|");
// « Le 5 à 7 », « au 12 rue Racine », « 20 $ » : ces nombres ne sont pas des jours.
const notDay =
  "(?![\\d.,:/-]| ?\\$| a \\d{1,2}(?! ?(?:h|heures?|:))(?!\\d)| ?(?:h|heures?|dollars?|piastres?|piasses?|sous?|cents?|cennes?|" +
  "minutes?|fois|pourcent|personnes?|rue|avenue|boulevard|km|kg|ans|e|eme|up)\\b)";
const dayPattern = new RegExp(
  "(?<![a-z\\d-])(?:" +
    [
      "(?<iso>\\d{4}-\\d{2}-\\d{2})",
      `(?:(?<named>${week}) )?(?:le )?(?<day>\\d{1,2}|1er|premier) (?<month>${month})(?: (?<year>(?:19|20|21)\\d{2})(?! ?(?:\\$|dollars?|piastres?|piasses?)))?`,
      `(?<dated>${week}) (?:le )?(?<number>\\d{1,2}|1er)${notDay}`,
      `(?:la )?semaine (?<near>prochaine|derniere|passee) (?:le )?(?<within>${week})`,
      `(?<week>${week})s?(?: (?<side>prochaine?|dernier|passe)| (?:de )?(?:la semaine (?<far>prochaine|derniere|passee)|(?<same>cette semaine)))?`,
      "(?<after>apres demain)|(?<tomorrow>demain)|(?<before>avant hier)|(?<yesterday>hier)",
      "(?<today>aujourd hui|ce (?:matin|midi|soir)|cet apres midi|tantot|(?<!demain |hier |di |dimanche )a (?:matin|soir))",
      "dans (?<count>\\d{1,3}) (?<unit>jours?|semaines?|mois|ans?)",
      "il y a (?<ago>\\d{1,3}) (?<past>jours?|semaines?|mois|ans?)",
      `(?:le|au|du) (?<only>\\d{1,2}|1er|premier(?= (?:du|de ce) mois))(?: du mois (?<moon>prochain|dernier|passe)| (?<here>du mois|de ce mois)|${notDay}(?! (?:${month})\\b))`,
    ]
      .map((part) => `(?:${part})`)
      .join("|") +
    ")(?![a-z])",
  "g",
);

/** Dates prononcées, et s'il y en a une qui n'existe pas, comme le 31 avril. */
function readDays(text: string, today: string, direction: "future" | "past") {
  const forward = direction === "future";
  const found: Day[] = [];
  let wrong = false;
  const year = Number(today.slice(0, 4));
  const plainDay = (value: string) =>
    /^\d/.test(value) ? parseInt(value, 10) : 1;
  const move = (count: number, unit: string) =>
    /^(?:mois|an)/.test(unit)
      ? shiftMonth(today, count * (unit.startsWith("an") ? 12 : 1))
      : shiftDay(today, count * (unit.startsWith("semaine") ? 7 : 1));
  const monday = shiftDay(today, -((utc(today).getUTCDay() + 6) % 7));
  const inWeek = (name: string, side = "") =>
    shiftDay(
      monday,
      ((weekdays.indexOf(name) + 6) % 7) +
        (side === "prochaine" ? 7 : side ? -7 : 0),
    );
  const weekday = (name: string) =>
    (weekdays.indexOf(name) - utc(today).getUTCDay() + 7) % 7;
  // « Vendredi 16 » alors que le 16 est un samedi : la personne doit trancher.
  const checked = (date: string | undefined, name?: string) => {
    if (!date) return;
    const other = name && weekdays.indexOf(name) !== utc(date).getUTCDay();
    return other ? { date, between: [date] } : { date };
  };
  // Le 31 n'existe pas chaque mois : regarder jusqu'à deux mois plus loin.
  const numbered = (day: number) =>
    [0, 1, 2]
      .map((step) => {
        const first = utc(
          shiftMonth(today.slice(0, 7) + "-01", forward ? step : -step),
        );
        return civil(first.getUTCFullYear(), first.getUTCMonth(), day);
      })
      .find(
        (value) =>
          value !== undefined && (forward ? value >= today : value <= today),
      );
  const read = (g: Record<string, string>): Day | undefined => {
    if (g.iso) {
      const [y, m, d] = g.iso.split("-").map(Number);
      return checked(civil(y, m - 1, d));
    }
    if (g.month) {
      const index = months.indexOf(g.month);
      const day = plainDay(g.day);
      let date = civil(g.year ? Number(g.year) : year, index, day);
      const missed = !date || (forward ? date < today : date > today);
      if (!g.year && missed) {
        const other = civil(year + (forward ? 1 : -1), index, day);
        // Un 29 février lointain mérite une question plutôt qu'une supposition.
        date =
          !date && other && other > shiftDay(today, 366) ? undefined : other;
      }
      return checked(date, g.named);
    }
    if (g.dated) return checked(numbered(plainDay(g.number)), g.dated);
    if (g.within) return { date: inWeek(g.within, g.near) };
    if (g.week) {
      if (g.far || g.same) return { date: inWeek(g.week, g.far) };
      const gap = weekday(g.week);
      const back = g.side ? !g.side.startsWith("prochain") : !forward;
      const date = shiftDay(today, back ? gap - 7 : gap || 7);
      return !g.side && gap === 0 ? { date, between: [today, date] } : { date };
    }
    if (g.after) return { date: shiftDay(today, 2) };
    if (g.tomorrow) return { date: shiftDay(today, 1) };
    if (g.before) return { date: shiftDay(today, -2) };
    if (g.yesterday) return { date: shiftDay(today, -1) };
    if (g.today) return { date: today };
    if (g.count) return { date: move(Number(g.count), g.unit) };
    if (g.ago) return { date: move(-Number(g.ago), g.past) };
    const day = plainDay(g.only);
    if (!g.moon && !g.here) return checked(numbered(day));
    const away = g.here ? 0 : g.moon === "prochain" ? 1 : -1;
    const first = utc(shiftMonth(today.slice(0, 7) + "-01", away));
    return checked(civil(first.getUTCFullYear(), first.getUTCMonth(), day));
  };
  const said = digits(text).replace(/(?<= )-|-(?= )/g, " ");
  let last = 0;
  for (const match of said.matchAll(dayPattern)) {
    const { index } = match;
    const g = match.groups as Record<string, string>;
    // « Le 45 » est une adresse ou un numéro, pas une date impossible.
    if (plainDay(g.only ?? g.number ?? "1") > 31) continue;
    let day = read(g);
    const end = index + match[0].length;
    // « Lundi en huit » : une semaine plus tard que lundi.
    const later = /^ en (8|15)(?! ?(?:h|heures?|minutes?)\b)(?!\d)/.exec(
      said.slice(end),
    );
    if (day && later && (g.week || g.today || g.tomorrow)) {
      const more = later[1] === "8" ? 7 : 14;
      const gap = g.week ? weekday(g.week) : 0;
      const start = g.week ? shiftDay(today, gap) : day.date;
      const date = shiftDay(start, more);
      day =
        g.week && !gap
          ? { date, between: [date, shiftDay(date, 7)] }
          : { date };
    }
    if (!day || day.date < "2000-01-01" || day.date > "2100-12-31") {
      wrong = true;
      continue;
    }
    const before = said.slice(0, index);
    if (
      match[0].startsWith("du ") ||
      (/\b(?:d|de|du)(?: (?:la|le|ce))? $/.test(before) &&
        !/\bdate (?:d|de|du)(?: (?:la|le|ce))? $/.test(before))
    )
      day.of = true;
    if (
      found.length &&
      /^ ou(?: bien)?(?: le)? $/.test(said.slice(last, index))
    )
      day.or = true;
    found.push(day);
    last = end;
  }
  return { found, wrong };
}

/**
 * Dates prononcées, dans l'ordre. « Vendredi » un vendredi reste une question.
 * Une échéance regarde vers l'avant, une dépense vers l'arrière.
 */
export const days = (
  text: string,
  today: string,
  direction: "future" | "past" = "future",
) => readDays(text, today, direction).found;

/** Une date a été dite, mais elle n'existe pas au calendrier. */
export const misdated = (text: string, today: string) =>
  readDays(text, today, "future").wrong;

/** « Tous les lundis », « chaque mois » : NOVA ne répète rien, il faut le dire. */
export const repeats = (text: string) =>
  new RegExp(
    `\\btou(?:s|tes) les (?:\\d+ )?(?:jours?|matins?|midis?|soirs?|semaines?|mois|ans|annees|heures|(?:${week})s?)\\b` +
      `|\\bchaque (?:jour|matin|midi|soir|semaine|mois|annee|${week})\\b` +
      "|\\b(?:une|\\d+) fois par (?:jour|semaine|mois|an)\\b|\\baux \\d+ (?:jours|semaines|mois)\\b",
  ).test(digits(text));

export type Span = { from: string; until: string; label: string };

/** Semaine, mois ou année dont la personne demande le total ou la liste. */
export function period(
  text: string,
  today: string,
  direction: "future" | "past" = "past",
): Span | undefined {
  const said = digits(text);
  const monday = shiftDay(today, -((utc(today).getUTCDay() + 6) % 7));
  const first = today.slice(0, 7) + "-01";
  const year = Number(today.slice(0, 4));
  const longDay = (date: string) =>
    dayName.format(utc(date)).replace(/^1 /, "1er ");

  const since = /\bdepuis (.+)/.exec(said);
  if (since) {
    // Un jour de semaine dit aujourd'hui même renvoie à la semaine d'avant.
    const start = days(since[1], today, "past")[0];
    const from = start?.between
      ? shiftDay(today, -7)
      : (start?.date ?? period(since[1].replace(/^l /, "cette "), today)?.from);
    if (from && from <= today)
      return {
        from,
        until: shiftDay(today, 1),
        label: `depuis le ${longDay(from)}`,
      };
  }
  const recent =
    /\b(\d{1,3}) (?:derniers? jours|jours (?:derniers|passes))\b/.exec(said);
  if (recent && Number(recent[1]) > 0)
    return {
      from: shiftDay(today, 1 - Number(recent[1])),
      until: shiftDay(today, 1),
      label: `les ${recent[1]} derniers jours`,
    };
  if (/\b(?:fin de semaine|week end|weekend)\b/.test(said)) {
    const saturday = shiftDay(monday, 5);
    const weeks =
      /\b(?:semaine|end|weekend) (?:derniere?|passee?)\b/.test(said) ||
      (direction === "past" && today < saturday)
        ? -7
        : /\b(?:semaine|end|weekend) prochaine?\b/.test(said) &&
            today >= saturday
          ? 7
          : 0;
    const from = shiftDay(saturday, weeks);
    return {
      from,
      until: shiftDay(from, 2),
      label: `la fin de semaine du ${longDay(from)}`,
    };
  }
  // « Du 1er au 15 décembre », « de lundi à mercredi ».
  const [start, stop, more] = days(said, today, direction);
  if (
    stop &&
    !more &&
    !stop.or &&
    /\b(?:du|de|entre) .*\b(?:au|a|et) /.test(said) &&
    !since
  ) {
    const to = stop.date;
    // « Du 1er » n'a pas de mois : il suit celui de la fin.
    const from =
      start.date <= to ? start.date : to.slice(0, 8) + start.date.slice(8);
    if (from <= to && shiftDay(from, 366) >= to)
      return {
        from,
        until: shiftDay(to, 1),
        label: `du ${longDay(from)} au ${longDay(to)}`,
      };
  }
  const around = /\bsemaine (?=du |de l )/.exec(said);
  const inside =
    around && days(said.slice(around.index + 8), today, direction)[0];
  if (inside) {
    const from = shiftDay(
      inside.date,
      -((utc(inside.date).getUTCDay() + 6) % 7),
    );
    return {
      from,
      until: shiftDay(from, 7),
      label: `la semaine du ${longDay(from)}`,
    };
  }
  if (/\bsemaine (derniere|passee)\b/.test(said))
    return {
      from: shiftDay(monday, -7),
      until: monday,
      label: "la semaine dernière",
    };
  if (/\bsemaine prochaine\b/.test(said))
    return {
      from: shiftDay(monday, 7),
      until: shiftDay(monday, 14),
      label: "la semaine prochaine",
    };
  if (/\b(cette|de la|la) semaine\b/.test(said))
    return { from: monday, until: shiftDay(monday, 7), label: "cette semaine" };
  const named = new RegExp(
    `\\b(?:en|de|d|pour|mois de|mois d) (${months.join("|")})(?: a (${months.join("|")}))?(?: (\\d{4}))?\\b`,
  ).exec(said);
  if (named) {
    const index = months.indexOf(named[1]);
    const length = named[2]
      ? ((months.indexOf(named[2]) - index + 12) % 12) + 1
      : 1;
    let from = `${named[3] ?? year}-${String(index + 1).padStart(2, "0")}-01`;
    if (!named[3] && direction === "past" && from > today)
      from = shiftMonth(from, -12);
    if (!named[3] && direction === "future" && from < first)
      from = shiftMonth(from, 12);
    const until = shiftMonth(from, length);
    const label = monthName.format(utc(from));
    return {
      from,
      until,
      label:
        length === 1
          ? label
          : `de ${label} à ${monthName.format(utc(shiftMonth(until, -1)))}`,
    };
  }
  if (/\bmois (dernier|passe)\b/.test(said))
    return {
      from: shiftMonth(first, -1),
      until: first,
      label: "le mois dernier",
    };
  if (/\bmois prochain\b/.test(said))
    return {
      from: shiftMonth(first, 1),
      until: shiftMonth(first, 2),
      label: "le mois prochain",
    };
  if (/\b(ce|du|le) mois\b/.test(said))
    return { from: first, until: shiftMonth(first, 1), label: "ce mois-ci" };
  const written = /\b(?:en|annee|de) (20\d{2})\b(?! ?\$)/.exec(said);
  const whole = written
    ? Number(written[1])
    : /\ban(?:nee)? (?:derniere?|passee?)\b/.test(said)
      ? year - 1
      : /\ban(?:nee)? prochaine?\b/.test(said)
        ? year + 1
        : /\b(cette|de l|l) annee\b/.test(said)
          ? year
          : undefined;
  if (whole)
    return {
      from: `${whole}-01-01`,
      until: `${whole + 1}-01-01`,
      label:
        whole === year
          ? "cette année"
          : whole === year - 1
            ? "l'an dernier"
            : `l'année ${whole}`,
    };
}
const dayName = new Intl.DateTimeFormat("fr-CA", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat("fr-CA", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const calendar = new RegExp(
  "^(?:aujourd|hier|avant|apres|demain|depuis|ce|cet|cette|ces|ci|semaines?|mois|ans?|annees?|jours?|journee|" +
    "matin|midi|soir|derniere?s?|prochaine?s?|passee?s?|debut|fin|milieu|total|tout|tous|toutes?|" +
    "depenses?|argent|somme|montant|moment|instant|date|sous?|dollars?|piastres?|piasses?|cents?|cennes?|" +
    `un|une|deux|trois|\\d.*|${week}|${months.join("|")})$`,
);
/** Ce dont on demande le total : « en épicerie », « pour le taxi ». Les dates n'en sont pas. */
export function topic(part: string, known: string[], text: string) {
  const said = plain(part);
  const named = known
    .filter((name) => plain(name) && ` ${said} `.includes(` ${plain(name)} `))
    .sort((a, b) => b.length - a.length)[0];
  if (named) return named;
  for (const [, word] of said.matchAll(
    /\b(?:en|pour|chez|dans|au|aux|de|d) (?:(?:de la|le|la|les|l|du|des|mon|ma|mes) )?([a-z0-9]+)/g,
  ))
    if (!calendar.test(word)) return verbatim(text, word) ?? word;
}

export type Moment = { at: string; vague: boolean };
const moment = new RegExp(
  "(?<lead>pendant |durant |dans |duree de |dur(?:e|era) |pour |de |(?<=^| )d )?" +
    "(?:(?<!apres |avant )\\b(?<word>midi|minuit)" +
    `|(?<![\\d.,:/-])(?<hour>\\d{1,2}) ?(?:(?:h|heures?)(?: ?(?<minute>\\d{1,2})(?![\\d.,]| ?\\$| ?(?:h|heures?|dollars?|sous|cents?|personnes?|invites?|${month})\\b))?|:(?<colon>\\d{2}))(?![a-z\\d]))` +
    "(?<part> et quart| et demie?| moins (?:le )?quart| moins \\d{1,2}(?! ?(?:\\$|dollars?|piastres?))| et \\d{1,2}(?=$| (?:demain|pour|avec|chez|le|la|ce|du|de|au)\\b))?" +
    "(?<tail> du matin| de l apres midi| de l avant midi| du soir| de la nuit| plus tard| plus tot| pm| am)?\\b",
  "g",
);

const clockText = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const unit = "(?:h|heures?)";
/** Ramène « 9h-11h », « de 9 à 11 h » et « 8 pm » à une seule façon d'écrire l'heure. */
const clock = (text: string) =>
  digits(text)
    .replace(/(?<=\d ?|h |heures? )(p|a) ?m\b/g, "$1m")
    .replace(/(?<![\d.,:/-])(\d{1,2}) ?(pm|am)\b/g, "$1 h $2")
    .replace(
      new RegExp(
        `(?<![\\d.,:/-])(\\d{1,2})( ?${unit}(?: ?\\d{2})?|:\\d{2})? ?- ?(?=\\d{1,2} ?(?:${unit}\\b|h\\d|:))`,
        "g",
      ),
      (_, hours, rest) => `${hours}${rest ?? " h"} a `,
    )
    .replace(
      new RegExp(
        `\\b(de|entre) (\\d{1,2}) (a|et) (?=\\d{1,2} ?(?:${unit}\\b|h\\d|:))`,
        "g",
      ),
      "$1 $2 h $3 ",
    )
    // « De 9 à 5 » se comprend seul, « de 3 à 4 personnes » ne parle pas d'heures.
    .replace(
      new RegExp(
        `\\b(de|entre) (\\d|1\\d|2[0-3]) (a|et) (\\d|1\\d|2[0-3])(?=$| (?:demain|aujourd|le|pour|avec|chez|au|ce|cet|et|puis|${week})\\b)`,
        "g",
      ),
      "$1 $2 h $3 $4 h",
    );

/** Heures et durées prononcées. Une heure de 1 à 5 sans précision est marquée vague. */
export function hoursOf(text: string) {
  const said = clock(text);
  const near = "(?:ce|cet|a|au|demain|hier|le|l|en|[a-z]+di|dimanche)";
  const evening = new RegExp(`\\b${near}(?: au)? soir(?:ee)?\\b`).test(said);
  const afternoon = new RegExp(
    `(?<!\\bde )\\b${near} (?:apres midi|aprem)\\b`,
  ).test(said);
  const morning = new RegExp(`\\b${near}(?: au)? matin(?:ee)?\\b`).test(said);
  const moving =
    /\b(?:repousse|retarde|recule|decale|avance|devance)[rz]?\b/.test(said);
  const times: { raw: number; tail?: string; start: number; end: number }[] =
    [];
  const durations: number[] = [];
  let shift: number | undefined;
  const add = (minutes: number, after: string) => {
    durations.push(minutes);
    if (/^ ?plus tard/.test(after)) shift = minutes;
    if (/^ ?plus tot/.test(after)) shift = -minutes;
    if (
      shift === undefined &&
      /\b(?:repousse|retarde|recule|decale)/.test(said)
    )
      shift = minutes;
    if (shift === undefined && /\b(?:avance|devance)/.test(said))
      shift = -minutes;
  };
  for (const match of said.matchAll(
    /(?<quarter>1|3) quarts? d heure|(?<half>1 )?demi heure|(?<!\b(?:h|heures?) )(?<![\d.,:/-])(?<minutes>\d{1,3}) ?(?:minutes?|min)\b/g,
  )) {
    const { quarter, minutes } = match.groups!;
    const value = quarter
      ? Number(quarter) * 15
      : minutes
        ? Number(minutes)
        : 30;
    if (value) add(value, said.slice(match.index + match[0].length));
  }
  for (const match of said.matchAll(moment)) {
    const g = match.groups!;
    const end = match.index + match[0].length;
    const after = said.slice(end);
    const exact = /(moins|et) (\d+)/.exec(g.part ?? "");
    const part = exact
      ? Number(exact[2]) * (exact[1] === "et" ? 1 : -1)
      : g.part?.includes("demi")
        ? 30
        : g.part?.includes("moins")
          ? -15
          : g.part
            ? 15
            : 0;
    const whole = g.word ? (g.word === "midi" ? 12 : 0) : Number(g.hour);
    const minute = Number(g.minute ?? g.colon ?? 0);
    const raw = (whole || part >= 0 ? whole : 24) * 60 + minute + part;
    const lead = g.lead?.trim();
    const next = /^ (?:a|jusqu a) (\d{1,2}|midi|minuit)(?![\d.,:/-]| ?\$)/.exec(
      after,
    );
    // « Une réunion de 2 h à 14 h » dure deux heures, elle ne finit pas à 14 h.
    const long =
      next &&
      /^de?$/.test(lead ?? "") &&
      raw <= 240 &&
      Number(next[1]) * 60 - raw >= 360;
    const range = next && !long;
    const relative = g.tail?.trim().startsWith("plus ");
    const lasting =
      !g.word &&
      !range &&
      !/^ (?:pm|am|du|de l)/.test(g.tail ?? "") &&
      (lead === "pour"
        ? // « À 9 h pour deux heures », mais « change la réunion pour 20 h ».
          times.length > 0 &&
          raw <= 720 &&
          !/\b(?:change|deplace|reporte|passe)/.test(said)
        : lead === "de"
          ? long ||
            (moving
              ? raw <= 720 &&
                !new RegExp(`^ (?:a|au|pour) (?:demain|${week}|\\d)`).test(
                  after,
                )
              : raw <= 480 && /\ba (?:\d{1,2} ?(?:h|:)|midi)/.test(after))
          : lead !== undefined);
    if (relative || lasting) {
      add(raw, relative ? g.tail! : after);
      continue;
    }
    if (raw >= 1440 || minute > 59) continue;
    times.push({
      raw,
      tail: g.tail?.trim(),
      start: match.index + (g.lead?.length ?? 0),
      end,
    });
  }
  const linked = (index: number) => {
    const next = times[index + 1];
    if (!next) return false;
    const between = said.slice(times[index].end, next.start).trim();
    return (
      /^(?:a|jusqu a|jusque)$/.test(between) ||
      /^(?:et |puis )?(?:ca |qui |se )*(?:fini(?:t|ra|ssant)?|termine(?:ra)?) (?:a|vers)$/.test(
        between,
      ) ||
      (between === "et" && /\bentre $/.test(said.slice(0, times[index].start)))
    );
  };
  const read: Moment[] = [];
  for (const [index, { raw, ...time }] of times.entries()) {
    // « De 2 h à 4 h de l'après-midi » : la précision vaut pour les deux heures.
    const next = times[index + 1];
    const tail =
      time.tail ?? (linked(index) && raw < next.raw ? next.tail : undefined);
    const hour = Math.floor(raw / 60);
    const late =
      tail === "du soir" ||
      tail === "pm" ||
      tail === "de l apres midi" ||
      (tail === "de la nuit" && hour >= 8) ||
      (!tail && evening && hour >= 5) ||
      (!tail && afternoon && hour >= 1 && hour <= 7);
    let minutes = late && hour >= 1 && hour < 12 ? raw + 720 : raw;
    if (tail === "am" && hour === 12) minutes -= 720;
    let vague = !tail && !late && !morning && hour >= 1 && hour <= 5;
    // « De 11 h à 2 h » : la fin vient après le début, elle ne laisse pas de doute.
    const start = index > 0 && linked(index - 1) ? read[index - 1] : undefined;
    if (vague && start && !start.vague) {
      vague = false;
      if (clockText(minutes + 720) > start.at) minutes += 720;
    }
    read.push({ at: clockText(minutes), vague });
  }
  return {
    durations,
    shift,
    range: times.some((_, index) => linked(index)),
    times: read,
  };
}

const local = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** Date et heure de Toronto d'un instant. */
export function inToronto(instant: string | Date) {
  const parts = Object.fromEntries(
    local
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/**
 * Instants possibles pour une heure locale : aucun au passage à l'heure d'été,
 * deux au retour à l'heure normale.
 */
export function instants(date: string, time: string) {
  return ["-04:00", "-05:00"]
    .map((offset) => new Date(`${date}T${time}:00${offset}`))
    .filter((value) => {
      if (Number.isNaN(value.getTime())) return false;
      const shown = inToronto(value);
      return shown.date === date && shown.time === time;
    })
    .map((value) => value.toISOString());
}

/** Reprend dans la demande le passage exact : accents, majuscules et lignes d'origine. */
export function verbatim(text: string, value: string) {
  const source = text.normalize("NFC");
  let flat = " ";
  const at: number[] = [-1];
  let index = 0;
  for (const letter of source) {
    const clean = plain(letter) || " ";
    for (const c of clean)
      if (c !== " " || flat.at(-1) !== " ") {
        flat += c;
        at.push(index);
      }
    index += letter.length;
  }
  const wanted = plain(value);
  const start = wanted ? `${flat} `.indexOf(` ${wanted} `) : -1;
  if (start < 0) return;
  const first = at[start + 1];
  const last = at[start + wanted.length];
  // La ponctuation finale reste si elle faisait partie de la valeur proposée.
  const closing = /[$%]$/.test(value.trim())
    ? /^\s*[$%]/
    : /[.!?)]$/.test(value.trim())
      ? /^\s*[$%]?[.!?)]+/
      : /^$/;
  const ending = closing.exec(source.slice(last + 1))?.[0] ?? "";
  return source.slice(first, last + 1) + ending;
}

/** Les mots qui entourent une valeur sans rien ajouter : « plutôt vendredi à 10 h ». */
export const valueWords = new Set(
  (
    "a au aux le la les l un une de du des d pour plutot disons c est etait non oui ok alors euh bon ben " +
    "vers jusqu et en fait ce cet cette dans h heure heures minute minutes min quart quarts demi demie " +
    "midi minuit matin soir soiree nuit apres avant demain hier aujourd hui premier 1er prochain prochaine " +
    "dernier derniere passe passee jour jours semaine semaines mois an ans annee lundi mardi mercredi jeudi " +
    "vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre " +
    "decembre dollar dollars piastre piastres piasse piasses sou sous cent cents cenne cennes cad canadien " +
    "canadiens moins pardon oups voulais dire je mets plus tard tot pm am tantot svp stp s il te plait " +
    "attends finalement passant me suis trompe erreur mais ah oh"
  ).split(" "),
);
