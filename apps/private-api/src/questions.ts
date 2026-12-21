import type { Kind, Plan } from "@nova/contracts";
import {
  days,
  hoursOf,
  inToronto,
  period,
  plain,
  shiftDay,
  verbatim,
} from "./french.ts";
import { dateOf, itemsOf, type Resolution, type Scene } from "./scene.ts";
import { commanding, covers, stems } from "./words.ts";
import {
  hour,
  list,
  money,
  nameDay,
  over,
  short,
  slot,
  titleOf,
} from "./wording.ts";
import type { Item } from "./wording.ts";

// Les questions dont la réponse se lit telle quelle dans l'espace. Aucune n'écrit.

type Ready = Extract<Resolution, { kind: "ready" }>;
const told = (
  step: Ready["steps"][number],
  name: string,
  rest: Partial<Ready> = {},
): Ready => ({
  kind: "ready",
  writes: [{ action: { name } }],
  steps: [step],
  ...rest,
});

const asking = new Set(
  (
    "quand quoi quel quelle quels quelles est ce que qui ou comment combien rendez vous tache taches depense " +
    "depenses note notes agenda heure heures jour date moi dis donne montre sais vois voir vais prevu prevue " +
    "nova donc prochain prochaine dernier derniere fois nous elle mot texte trouve cherche lis ouvre numero"
  ).split(" "),
);
/** Les mots qui nomment la chose cherchée, tels que la personne les a dits. */
function sought({ text }: Scene) {
  const words = plain(text)
    .split(" ")
    .filter((word) => stems(word, asking).length);
  return {
    wanted: stems(words.join(" ")),
    name: words.map((word) => verbatim(text, word) ?? word).join(" "),
  };
}

/** Ce qui vient d'être montré, s'il n'y en a qu'un. */
const only = (items: Item[]) =>
  items.length === 1 ? { kind: items[0].kind, id: items[0].id } : undefined;

const tell = (item: Item, today: string) => {
  const name = `« ${titleOf(item)} »`;
  switch (item.kind) {
    case "event":
      return `${name} ${nameDay(dateOf(item)!, today)}, de ${slot(item)}`;
    case "task":
      return item.due_date
        ? `${name}, tâche prévue pour ${nameDay(item.due_date, today)}`
        : `${name}, tâche sans échéance`;
    case "expense":
      return `${name} ${nameDay(item.spent_on, today)}, ${money(item.amount_cents)}`;
    default:
      return name;
  }
};

const writing = (plan: Plan) =>
  plan.decision === "confirmer" ||
  (plan.decision === "executer" &&
    plan.actions.some(({ name }) =>
      /^(?:create|add|update|move|set)_/.test(name),
    ));

const dated =
  /\b(?:quelle heure|quel jour|quelle date)\b|^(?:(?:ok|nova|bon|euh|et|dis|moi) )*quand\b|\b(?:c est|c etait|est|ca|sais|savoir|dire|moi) quand\b|\bquand$|^(?:est ce que )?(?:j ai(?: tu| deja)*|ai je) (?:un|une) (?:rendez vous|tache)\b/;
/** « C'est quand mon dentiste ? », « à quelle heure est le hockey ? » */
function when(scene: Scene, plan: Plan): Ready | undefined {
  const said = plain(scene.text);
  // « Écoute-moi quand je sors » n'est pas une question. « Je vois Léa quand jeudi ? », si.
  const sure = dated.test(said);
  if (!sure && !(/\bquand\b/.test(said) && scene.text.includes("?"))) return;
  if (writing(plan) || commanding.test(said)) return;
  const { wanted, name } = sought(scene);
  if (!wanted.length) return;
  const { space, period: known, today, now } = scene;
  const named = (kind: Kind) =>
    itemsOf(kind, space, known).filter((item) => {
      const title = stems(titleOf(item));
      return covers(title, wanted) || covers(wanted, title);
    });
  const events = named("event").filter((item) => item.kind === "event");
  const start = (item: (typeof events)[number]) => Date.parse(item.starts_at);
  const ahead = events
    .filter((item) => Date.parse(item.ends_at) >= now)
    .sort((a, b) => start(a) - start(b));
  const tasks = named("task").filter(
    (item) => item.kind === "task" && item.status === "pending",
  );
  const behind = [
    ...events
      .filter((item) => Date.parse(item.ends_at) < now)
      .sort((a, b) => start(b) - start(a)),
    ...named("expense"),
  ];
  const past =
    /\bderniere? fois\b|\b(?:etait|ai je|j ai)\b(?!(?: tu| deja)* (?:un|une) )/.test(
      said,
    );
  const found = (
    past ? [...behind, ...ahead, ...tasks] : [...ahead, ...tasks, ...behind]
  ).slice(
    0,
    ahead.length + tasks.length && !past ? ahead.length + tasks.length : 1,
  );
  if (!found.length && !sure) return;
  if (!found.length)
    return told(
      `Je ne trouve pas « ${name} » dans tes rendez-vous ni dans tes tâches.`,
      "list_events",
    );
  const few = found.slice(0, 3);
  const first = dateOf(few[0]);
  // « En janvier ? », alors que le rendez-vous tombe en décembre : on le dit.
  const span = past ? undefined : period(scene.text, today, "future");
  const within = few.some((item) => {
    const date = dateOf(item) ?? "";
    return !span || (date >= span.from && date < span.until);
  });
  return told(
    (within ? "" : `Rien de ce nom ${over(span!.label)}. `) +
      few.map((item) => tell(item, today)).join(". ") +
      ".",
    "list_events",
    {
      shown: only(few),
      view:
        few[0].kind === "event" && first
          ? { of: "events", from: first, until: shiftDay(first, 1) }
          : undefined,
    },
  );
}

/** « C'est quoi le code du cabanon ? » : la réponse est peut-être dans une note. */
function inNotes(scene: Scene, plan: Plan): Ready | undefined {
  if (plan.decision !== "refuser" && plan.decision !== "preciser") return;
  const said = plain(scene.text);
  if (
    !/^(?:ok )?(?:nova )?(?:c est (?:quoi|qui|ou)|quels?|quelles?|ou|donne moi|dis moi|cherche|trouve|lis|ouvre)\b/.test(
      said,
    )
  )
    return;
  const { wanted } = sought(scene);
  const found = scene.space.notes.filter((note) =>
    covers(stems(`${note.title} ${note.body}`), wanted),
  );
  if (!found.length || found.length > 3) return;
  if (found.length > 1)
    return told(
      `J'en trouve la trace dans ${list(found.map(({ title }) => `« ${title} »`))}.`,
      "find_notes",
    );
  return told(
    { name: "find_notes", label: "", query: found[0].title },
    "find_notes",
    { shown: { kind: "note", id: found[0].id } },
  );
}

/** « C'est quoi ma plus grosse dépense ? » Sans période, celle du mois en cours. */
function biggest(scene: Scene): Ready | undefined {
  const said = plain(scene.text);
  if (!/\bplus (?:grosse|grande|elevee|chere)s?\b/.test(said)) return;
  if (!/\bdepenses?\b|\bachat\b/.test(said) || commanding.test(said)) return;
  const { text, today, space, period: known } = scene;
  const day = days(text, today, "past")[0]?.date;
  const span =
    period(text, today) ??
    (day
      ? { from: day, until: shiftDay(day, 1), label: nameDay(day, today) }
      : period("ce mois", today)!);
  const [top] = itemsOf("expense", space, known)
    .filter((item) => item.kind === "expense")
    .filter((item) => item.spent_on >= span.from && item.spent_on < span.until)
    .sort((a, b) => b.amount_cents - a.amount_cents);
  const view = { of: "expenses" as const, from: span.from, until: span.until };
  if (!top)
    return told(`Aucune dépense pour ${span.label}.`, "sum_expenses", { view });
  return told(
    `Ta plus grosse dépense pour ${span.label} : « ${top.label} », ` +
      `${money(top.amount_cents)}, ${nameDay(top.spent_on, today)}.`,
    "sum_expenses",
    { view, shown: { kind: "expense", id: top.id } },
  );
}

const moments: [RegExp, string, number, number][] = [
  [/\b(?:matin|matinee|avant midi)\b/, " en avant-midi", 0, 12],
  [/\bapres midi\b/, " en après-midi", 12, 18],
  [/\b(?:soir|soiree)\b/, " en soirée", 17, 24],
];
/** « Chus-tu libre jeudi soir ? » : oui, ou ce qui occupe ce moment-là. */
function free(scene: Scene): Ready | undefined {
  const said = plain(scene.text);
  if (!/\b(?:libre|disponible|dispo)\b/.test(said) || commanding.test(said))
    return;
  const { text, today, space, period: known } = scene;
  if (period(text, today, "future")) return;
  const found = days(text, today)[0];
  const date = found?.between?.[0] ?? found?.date ?? today;
  const at = hoursOf(text).times[0]?.at;
  const [, moment, from, until] = moments.find(([word]) => word.test(said)) ?? [
    undefined,
    "",
    0,
    24,
  ];
  const decimal = (time: string) =>
    Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
  const clock = (value: string) => {
    const { date: on, time } = inToronto(value);
    return on < date ? 0 : on > date ? 24 : decimal(time);
  };
  const busy = itemsOf("event", space, known).filter((item) => {
    if (item.kind !== "event") return false;
    const [start, end] = [clock(item.starts_at), clock(item.ends_at)];
    if (at) return start <= decimal(at) && end > decimal(at);
    return start < until && end > from;
  });
  const whole = !at && !moment;
  const view = { of: "events" as const, from: date, until: shiftDay(date, 1) };
  return told(
    busy.length
      ? (whole ? "Pas toute la journée : " : "Non : ") +
          `${list(busy.slice(0, 3).map((item) => tell(item, today)))}.`
      : `Oui, rien à l'agenda ${nameDay(date, today)}` +
          `${at ? " à " + hour(at) : moment}.`,
    "list_events",
    { view, shown: only(busy) },
  );
}

/** « C'est quoi qui presse le plus ? » : les retards, puis les priorités élevées. */
function pressing(scene: Scene): Ready | undefined {
  const said = plain(scene.text);
  if (
    !/\b(?:presse|pressant|urgent|prioritaire|plus important)\b/.test(said) ||
    !/\b(?:quoi|qu est ce|quelles?|quels?|y a t il)\b/.test(said) ||
    commanding.test(said)
  )
    return;
  const { space, today } = scene;
  const open = space.tasks.filter(({ status }) => status === "pending");
  const late = open.filter(({ due_date }) => due_date && due_date < today);
  const high = open.filter(
    (task) => task.priority === "high" && !late.includes(task),
  );
  const name = (tasks: typeof open) => short(tasks.map(({ title }) => title));
  const lines = [
    late.length ? `En retard : ${name(late)}.` : "",
    high.length ? `En priorité élevée : ${name(high)}.` : "",
  ].filter(Boolean);
  return told(
    lines.join(" ") || "Rien ne presse pour le moment.",
    "list_tasks",
  );
}

/** Les réponses qui n'attendent rien du modèle, ou que le modèle a manquées. */
export const lookUp = (scene: Scene, plan: Plan) =>
  when(scene, plan) ??
  free(scene) ??
  biggest(scene) ??
  pressing(scene) ??
  inNotes(scene, plan);

/** « C'est quoi mon prochain rendez-vous ? », ou les trois prochains. */
export function upcoming({ text, space, period, now, today }: Scene): Ready {
  const count = /\bprochains\b/.test(plain(text)) ? 3 : 1;
  const found = itemsOf("event", space, period)
    .filter((item) => item.kind === "event")
    .filter((item) => Date.parse(item.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, count);
  if (!found.length) return told("Aucun rendez-vous à venir.", "list_events");
  const { date } = inToronto(found[0].starts_at);
  const lines = found.map((item) => tell(item, today));
  return told(
    found.length > 1
      ? `Tes prochains rendez-vous : ${list(lines)}.`
      : `Ton prochain rendez-vous : ${lines[0]}.`,
    "list_events",
    {
      shown: only(found),
      view: { of: "events", from: date, until: shiftDay(date, 1) },
    },
  );
}
