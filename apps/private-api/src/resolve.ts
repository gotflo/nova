import type { Intent, Kind, Plan } from "@nova/contracts";
import {
  bounds,
  instant,
  minutes,
  place,
  Unsure,
  type Busy,
} from "./agenda.ts";
import {
  amounts,
  days,
  digits,
  hoursOf,
  inToronto,
  loose,
  misdated,
  period as spokenPeriod,
  plain,
  repeats,
  shiftDay,
  topic,
  unitPrice,
  verbatim,
  type Day,
} from "./french.ts";
import {
  clauses,
  clocks,
  creations,
  dated,
  dollars,
  later,
  marker,
  marks,
  merge,
  opening,
  settle,
  untitle,
  type Of,
  type Reader,
} from "./lot.ts";
import { lookUp, upcoming } from "./questions.ts";
import {
  itemsOf,
  refuse,
  Stop,
  unclear,
  type Resolution,
  type Scene,
  type Span,
  type Write,
} from "./scene.ts";
import { counted, spent } from "./spending.ts";
import {
  alreadyDone,
  everyKind,
  find,
  finished,
  named,
  removal,
  strike,
} from "./target.ts";
import * as words from "./words.ts";
import {
  contains,
  destinations,
  hour,
  isReading,
  kinds,
  list,
  longDate,
  money,
  nameDay,
  slot,
  taskChanges,
  theme,
  titleOf,
  weekdayOf,
  whichOf,
  type Item,
  type Question,
  type Reading,
} from "./wording.ts";

const capital = (text: string) =>
  text.charAt(0).toLocaleUpperCase("fr-CA") + text.slice(1);

class Resolver {
  /** L'action en cours de lecture, pour rattacher la réponse à la bonne question. */
  at = 0;
  private readonly writes: Write[] = [];
  private readonly steps: (string | Reading)[] = [];
  private view?: Span;
  private shown?: { kind: Kind; id: string };
  private readonly text: string;
  private readonly actions: Intent[];
  /** La demande sans les noms ni les textes dictés : un titre ne fixe pas une date. */
  private readonly bare: string;
  /** La demande sans les textes dictés, mais avec le nom des lignes visées. */
  private readonly naming: string;
  /** Le passage de la demande propre à chaque action d'un lot, s'il est clair. */
  private readonly own: (string | undefined)[];
  /** Les actions dans l'ordre où la personne les nomme. */
  private readonly order: number[];
  private readonly events: Busy[];

  constructor(
    private readonly scene: Scene,
    actions: Intent[],
    /** « Le plombier est appelé » : les mots ont déjà dit que c'est terminé. */
    private readonly achieved = false,
  ) {
    const { said } = scene;
    this.text = plain(said);
    this.actions = merge(
      actions.map((action) => untitle(action, said)),
      said,
    );
    this.events = [...scene.period.events];
    const fields = ["title", "label", "body", "append", "query", "reference"];
    const quoted = this.actions
      .flatMap((action, index) =>
        fields.flatMap((field) => {
          const value = (action as Record<string, unknown>)[field];
          const exact = typeof value === "string" && verbatim(said, value);
          return exact ? [{ index, field, exact }] : [];
        }),
      )
      .sort((a, b) => b.exact.length - a.exact.length);
    const without = (texts: typeof quoted) =>
      texts.reduce((rest, { exact }) => rest.replace(exact, " "), said);
    this.bare = without(quoted);
    this.naming = without(quoted.filter(({ field }) => field !== "reference"));
    const marked = quoted.reduce(
      (rest, { exact, index }) => rest.replace(exact, marker(index)),
      said,
    );
    this.own =
      this.actions.length > 1
        ? clauses(marked, this.actions.length)
        : [this.bare];
    this.order = [...new Set(marks(marked))];
  }

  run(): Resolution {
    for (const [index, action] of this.actions.entries()) {
      this.at = index;
      this.step(index, action);
    }
    // Deux changements de la même ligne dans un lot se contrediraient sur la version.
    const touched = this.writes.flatMap(({ before }) => before?.id ?? []);
    if (new Set(touched).size !== touched.length) throw unclear();
    const { writes, steps, view, shown } = this;
    return { kind: "ready", writes, steps, view, shown };
  }

  private get alone() {
    return this.actions.length === 1;
  }
  private clause(index: number) {
    return this.own[index] ?? this.bare;
  }
  private answers(index: number) {
    return this.scene.answers[index] ?? [];
  }
  private push(name: string, step: string | Reading) {
    this.writes.push({ action: { name } });
    this.steps.push(step);
  }
  private change(item: Item, name: string, fields: object) {
    const { id, version } = item;
    const action = { name, id, version, ...fields };
    this.writes.push({ action, before: item });
  }

  private target(
    index: number,
    kind: Kind,
    reference: string,
    prefer?: (item: Item) => boolean,
  ): Item {
    const { space, period, fixed } = this.scene;
    const { none } = kinds[kind];
    if (fixed[index]) {
      const items = itemsOf(kind, space, period);
      const item = items.find(({ id }) => id === fixed[index]);
      if (!item) throw unclear(none);
      return item;
    }
    // « Planifie Atelier à 9 h et décale-le » : la ligne n'existe pas encore.
    const coming = this.actions
      .slice(0, index)
      .some(({ name }) => creations.includes(name) && name.endsWith(kind));
    if (reference === "@last" && coming) throw unclear();
    const found = find(this.scene, kind, reference, this.naming, { prefer });
    if ("none" in found) throw unclear(none);
    if ("item" in found) return found.item;
    const { items } = found;
    const message = whichOf(kind, items);
    throw new Stop({ kind: "choice", index, message, items });
  }

  /** Le texte tel que la personne l'a dit. Un mot inventé par le modèle arrête tout. */
  private exact(value: string | undefined) {
    const text = value?.trim();
    if (!text) return;
    const whole = verbatim(this.scene.text, text);
    if (whole) return whole;
    // Une liste d'articles : chaque ligne doit avoir été dite.
    const lines = text.split("\n").filter((line) => line.trim());
    const parts = lines.flatMap(
      (line) => verbatim(this.scene.text, line) ?? [],
    );
    if (lines.length < 2 || parts.length < lines.length) throw unclear();
    return parts.map(capital).join("\n");
  }
  /** La catégorie est facultative : inventée, elle est seulement ignorée. */
  private category(value: string | undefined) {
    const found = value && verbatim(this.scene.text, value);
    return found ? { category: capital(found) } : {};
  }

  /**
   * Lit une valeur dans le passage propre à l'action. Si le découpage ne tient pas,
   * « taxi et pain à 12 $ et 15 $ », les valeurs suivent l'ordre des noms.
   */
  private local<T>(index: number, reader: Reader<T>): T {
    const { of, read, count, nth, crowded } = reader;
    const own = this.own[index];
    const whole = read(this.bare);
    const peers = this.order.filter((i) => of.includes(this.actions[i].name));
    if (peers.length < 2) return own === undefined ? whole : read(own);
    const broken = peers.some(
      (i) => this.own[i] === undefined || crowded(read(this.own[i])),
    );
    if (broken && count(whole) === peers.length)
      return nth(whole, peers.indexOf(index));
    return read(own ?? "");
  }

  /** La date proposée n'est gardée que si la personne l'a prononcée. */
  private date(
    index: number,
    proposed: string | null | undefined,
    direction: "future" | "past" = "future",
  ): string | undefined {
    const { today } = this.scene;
    const creating = creations.includes(this.actions[index].name);
    const calendar: Reader<Day[]> = {
      of: dated,
      read: (text) => {
        const all = days(text, today, direction);
        const free = all.filter((day) => !day.of);
        // Pour une ligne existante, « mon taxi d'hier » dit laquelle, pas quand.
        const kept = creating && !free.length ? all : free;
        return [...new Map(kept.map((day) => [day.date, day])).values()];
      },
      count: (value) => value.length,
      nth: (value, rank) => value.slice(rank, rank + 1),
      crowded: (value) => value.length > 1,
    };
    const ask = (message: string) => new Unsure(message, "date");
    const given = this.answers(index).findLast(
      (text) => days(text, today, direction).length || misdated(text, today),
    );
    const clause = given ?? this.clause(index);
    if (misdated(clause, today))
      throw ask("Cette date n'existe pas au calendrier. Laquelle choisis-tu ?");
    const span = spokenPeriod(clause, today, direction);
    if (creating && span && /^du /.test(span.label))
      throw ask("Je note une seule date à la fois. Laquelle choisis-tu ?");
    let spoken =
      given === undefined ? this.local(index, calendar) : calendar.read(given);
    if (!spoken.length && !this.alone) {
      // « Atelier demain à 9 h et Dentiste à 11 h » : la date vaut pour les deux.
      const all = calendar.read(this.bare);
      const shared =
        /\bmeme (?:jour|date|journee)\b/.test(plain(clause)) ||
        (proposed && (!opening.test(digits(clause)) || this.trails(index)));
      if (all.length === 1 && shared) spoken = all;
    }
    const found =
      spoken.length === 1
        ? spoken[0]
        : spoken.find(
            ({ date, between }) =>
              proposed && (date === proposed || between?.includes(proposed)),
          );
    if (!found || spoken.some((day) => day.or)) {
      const meant = days(clause, today, direction).some(
        (day) => day.of && day.date === proposed,
      );
      // Le modèle invente parfois une date : sans un mot de calendrier, il n'y en a pas.
      const invented = !calendarly(this.scene.said);
      if (!spoken.length)
        if (!proposed || proposed === today || meant || invented) return;
      const dates = spoken
        .slice(0, 3)
        .map(({ date }) => "le " + longDate(date));
      throw ask(
        dates.length
          ? `Quelle date : ${dates.join(" ou ")} ?`
          : "Quelle date ? Dis par exemple « demain » ou « le 16 janvier ».",
      );
    }
    const { date, between } = found;
    if (between?.length === 2)
      throw ask(
        `Quel ${weekdayOf(date)} : le ${longDate(between[0])} ou le ${longDate(between[1])} ?`,
      );
    if (between)
      throw ask(
        `Le ${longDate(date)} est un ${weekdayOf(date)}. Quelle date choisis-tu ?`,
      );
    return date;
  }
  /** « Ajoute Lavage et Courses pour demain » : la date finale vaut pour tout le lot. */
  private trails(index: number) {
    const last = this.order.at(-1) ?? index;
    const end = this.own[last] ?? "";
    return (
      last !== index &&
      days(end, this.scene.today).length > 0 &&
      !opening.test(digits(end))
    );
  }

  private amount(
    index: number,
    proposed: number | undefined,
    missing?: string,
  ): number | undefined {
    const ask = (message: string, yes?: string) =>
      new Unsure(message, "amount", yes);
    const given = this.answers(index).findLast(
      (text) => dollars.count(amounts(text)) || loose(text).length === 1,
    );
    const { cents, broken, foreign } =
      given === undefined ? this.local(index, dollars) : amounts(given);
    if (foreign)
      throw refuse(
        "Aucune modification. NOVA compte seulement en dollars canadiens.",
      );
    // « 20 $ 12 beignes » ne se voit qu'avec le nom, retiré de la lecture.
    const doubtful = this.alone && amounts(this.scene.said).broken;
    if (broken || (given === undefined && doubtful))
      throw ask(
        "Un montant doit dépasser zéro et s'arrêter aux cents. Quel est le bon montant ?",
      );
    if (given === undefined && this.alone) {
      const each = unitPrice(this.scene.said);
      if (each?.count) {
        const total = money(each.count * each.cents);
        throw ask(
          `${each.count} fois ${money(each.cents)}, ça fait ${total}. C'est bien le total ?`,
          total,
        );
      }
      if (each) throw ask("Quel est le montant total ?");
      if (/\b(?:separe|divise|partage|moitie moitie)/.test(this.text))
        throw ask("Quelle est ta part ?");
    }
    const wanted = Math.round((proposed ?? 0) * 100);
    if (cents.includes(wanted)) return wanted;
    if (cents.length === 1) return cents[0];
    if (!cents.length) {
      // « 12,50 pour le taxi » : le signe manque, mais les sous sont écrits.
      const [first, other] = loose(given ?? this.clause(index));
      const sure = given !== undefined || first?.exact;
      if (first && !other && (sure || first.cents === wanted))
        return first.cents;
      if (!proposed && !missing) return;
    }
    throw ask(missing ?? "Quel est le bon montant ?");
  }

  private hours(index: number, action: { start?: string; end?: string }) {
    const clause = this.clause(index);
    const ending =
      !hoursOf(clause).durations.length &&
      /\b(?:jusqu|fini\w*|termine\w*|dure|durera)\b/.test(plain(clause));
    let first = this.local(index, clocks);
    if (!first.times.length && /\bmeme heure\b/.test(plain(clause)))
      first = { ...first, times: hoursOf(this.bare).times.slice(0, 1) };
    const { times, durations, range, shift } = this.answers(index).reduce(
      (read, text) => settle(read, text, ending),
      first,
    );
    const clear = times.length < 2 || (times.length === 2 && range);
    const start = clear
      ? times[0]
      : times.find((time) => time.at === action.start);
    const end = clear ? times[1] : undefined;
    if (!start && times.length)
      throw new Unsure("À quelle heure commence le rendez-vous ?");
    for (const time of [start, end])
      if (time?.vague)
        throw new Unsure(
          `${hour(time.at)} du matin ou ${hour(later(time.at))} ?`,
        );
    if (start && !end && ending && !durations.length)
      throw new Unsure("À quelle heure finit le rendez-vous ?");
    return {
      start: start?.at,
      end: end?.at,
      length: times.length ? durations[0] : undefined,
      shift: times.length ? undefined : shift,
    };
  }

  /** Les rendez-vous du même lot comptent aussi dans les conflits. */
  private book(title: string, from: number, until: number, id?: string) {
    const event = place(this.events, title, from, until, id);
    const index = id ? this.events.findIndex((item) => item.id === id) : -1;
    if (index >= 0) this.events[index] = event;
    else this.events.push(event);
    const { date } = inToronto(event.starts_at);
    this.view = { of: "events", from: date, until: shiftDay(date, 1) };
    return event;
  }

  private step(index: number, action: Intent): void {
    if (isReading(action)) return this.read(index, action);
    switch (action.name) {
      case "navigate":
        return this.navigate(index, action);
      case "set_theme":
        return this.setTheme();
      case "create_task":
        return this.createTask(index, action);
      case "update_task":
        return this.updateTask(index, action);
      case "create_note":
        return this.createNote(action);
      case "update_note":
        return this.updateNote(index, action);
      case "add_expense":
        return this.addExpense(index, action);
      case "update_expense":
        return this.updateExpense(index, action);
      case "create_event":
        return this.createEvent(index, action);
      case "move_event":
        return this.moveEvent(index, action);
    }
  }

  private setTheme() {
    const value = words.themeIn(this.scene.text);
    if (!value) throw unclear("Veux-tu le mode sombre ou le mode clair ?");
    this.writes.push({ action: { name: "set_theme", theme: value } });
    this.steps.push(theme(value));
  }

  private navigate(index: number, action: Of<"navigate">) {
    const { space, period, today } = this.scene;
    // « Ouvre la note Brouillon » montre cette note, pas toute la liste.
    const notes = itemsOf("note", space, period);
    const [title, other] =
      action.target === "notes" && /\bnote\b/.test(this.text)
        ? named(this.text, notes)
        : [];
    if (title && !other) {
      const note = notes.find((item) => plain(titleOf(item)) === title)!;
      this.shown = { kind: "note", id: note.id };
      const query = titleOf(note);
      return this.push("find_notes", { name: "find_notes", label: "", query });
    }
    // « Montre mes dépenses de la semaine » : la période et son total, pas la rubrique.
    const name = { expenses: "sum_expenses", events: "list_events" }[
      action.target as string
    ] as "sum_expenses" | "list_events" | undefined;
    const part = this.alone ? this.text : this.clause(index);
    if (name && (spokenPeriod(part, today) || days(part, today).length))
      return this.read(index, { name });
    this.writes.push({ action });
    this.steps.push(destinations[action.target]);
  }

  private read(index: number, action: Of<Question>) {
    const { text, today, carry, space, period } = this.scene;
    const next =
      /\bprochaine?s? (?:rendez vous|evenements?|rencontres?)\b/.test(
        this.text,
      );
    if (action.name === "list_events" && next) {
      const { writes, steps, view, shown } = upcoming(this.scene);
      this.writes.push(...writes);
      this.steps.push(...steps);
      this.view = view;
      this.shown = shown;
      return;
    }
    if (action.name === "find_notes") {
      const asked = this.exact(action.query);
      // « Lis-moi la note du wifi » : s'il n'y en a qu'une, son texte est la réponse.
      const [note, more] = asked
        ? space.notes.filter((item) => contains(item, asked))
        : [];
      const alone = note && !more && /\b(?:lis|lire|relis)\b/.test(this.text);
      const query = alone ? note.title : asked;
      return this.push("find_notes", { name: "find_notes", label: "", query });
    }
    // Dans un lot, chaque question garde sa période : « puis le total d'hier ».
    const said = digits(text);
    const parts = said.split(
      /\b(?:puis|pis|ensuite|et (?=donne|dis|montre|liste|affiche|calcule|recalcule|combien|quel))\b/,
    );
    const part = this.alone
      ? said
      : parts.length === this.actions.length
        ? parts[index]
        : parts.at(-1)!;
    const { name, due } = asked(action.name, part, this.alone);
    if (name === "list_tasks" && /\ben retard\b/.test(this.text)) {
      const span = { from: "0001-01-01", until: today };
      return this.push(name, { name, label: "", span, late: true });
    }
    const direction = name === "sum_expenses" ? "past" : "future";
    const known = period.expenses.flatMap((item) => [
      item.category,
      item.label,
    ]);
    const about =
      name === "sum_expenses"
        ? (topic(part, known, text) ?? carry?.about)
        : undefined;
    const spoken = spokenPeriod(part, today, direction);
    const first = days(part, today, direction)[0];
    const kept = carry?.span && !spoken && !first ? carry : undefined;
    // « Combien j'ai mis chez Maxi ? » : sans période, le mois en cours.
    const wide =
      spoken ??
      (about && !first && !kept ? spokenPeriod("ce mois", today) : undefined);
    // « Mes rendez-vous de vendredi » un vendredi : la journée même.
    const date = first?.between?.[0] ?? first?.date ?? today;
    const day = { from: date, until: shiftDay(date, 1) };
    const span = wide
      ? { from: wide.from, until: wide.until }
      : (kept?.span ?? day);
    const label = wide?.label ?? kept?.label ?? nameDay(date, today);
    if (name === "list_tasks" && !wide && !first && !kept)
      return this.push(name, { name, label });

    const here = span.from === today && span.until === shiftDay(today, 1);
    const of = { sum_expenses: "expenses", list_tasks: "tasks" }[
      name as string
    ] as Span["of"] | undefined;
    this.view = { of: of ?? "events", ...span };
    // « Mes rendez-vous de demain », puis « décale-le » : s'il n'y en a qu'un, c'est lui.
    const within = (value: string | null) =>
      value !== null && value >= span.from && value < span.until;
    const events = period.events.filter((event) =>
      within(inToronto(event.starts_at).date),
    );
    const tasks = space.tasks.filter(
      (task) => task.status === "pending" && within(task.due_date),
    );
    const [single, more] =
      name === "list_events" ? events : name === "list_tasks" ? tasks : [];
    if (single && !more)
      this.shown = {
        kind: name === "list_events" ? "event" : "task",
        id: single.id,
      };
    this.writes.push({
      action:
        name === "get_day" && !here
          ? { name: "navigate", target: "events" }
          : { name },
    });
    this.steps.push({ name, label, span, about, open: here, due });
  }

  /** « Tous les lundis » : noté une fois, et dit clairement. */
  private once(index: number) {
    if (repeats(this.alone ? this.scene.said : this.clause(index)))
      this.steps.push(
        "Je ne sais pas encore répéter : c'est noté une seule fois.",
      );
  }

  private createTask(index: number, action: Of<"create_task">): void {
    const { name } = action;
    const clause = this.clause(index);
    // « J'ai fait le lavage » n'est pas une tâche à faire.
    if (alreadyDone(this.scene.said)) throw unclear(kinds.task.none);
    const { times } = hoursOf(clause);
    const asTask = /\btaches?\b/.test(this.text);
    // Une tâche n'a pas d'heure : « planifie Bilan vendredi à 16 h » va à l'agenda.
    if (!asTask && times.length) {
      const event: Of<"create_event"> = {
        name: "create_event",
        title: action.title,
        date: action.due_date,
      };
      // Les heures se lisent selon le nombre de rendez-vous du lot.
      this.actions[index] = event;
      return this.createEvent(index, event);
    }
    // « Ajoute acheter du lait à la note Épicerie » complète la note nommée.
    if (
      !asTask &&
      /\b(?:a|dans|sur) (?:la|ma|cette) (?:note|liste)\b/.test(this.text)
    ) {
      const { space, period } = this.scene;
      const notes = itemsOf("note", space, period);
      const [reference, other] = named(this.text, notes);
      if (reference && !other)
        return this.updateNote(index, {
          name: "update_note",
          reference,
          append: action.title,
        });
      if (/\bnote\b/.test(this.text)) throw unclear(kinds.note.none);
    }
    const title = capital(this.exact(action.title)!);
    const due_date = this.date(index, action.due_date);
    const priority = words.priorityIn(clause);
    const marked = priority === "normal" ? undefined : priority;
    this.writes.push({
      action: {
        name,
        title,
        ...(due_date && { due_date }),
        ...(marked && { priority: marked }),
      },
    });
    this.steps.push(
      `Tâche « ${title} » ajoutée` +
        (due_date ? ` pour le ${longDate(due_date)}` : "") +
        (marked
          ? `, en priorité ${marked === "high" ? "élevée" : "basse"}.`
          : "."),
    );
    if (times.length)
      this.steps.push("Une tâche n'a pas d'heure : elle n'est pas gardée.");
    this.once(index);
  }
  private updateTask(index: number, action: Of<"update_task">) {
    const clause = this.clause(index);
    // Le statut et la priorité se lisent dans les mots, pas dans la proposition.
    const status =
      action.status && (this.achieved ? "done" : words.statusIn(clause));
    const priority = action.priority && words.priorityIn(clause);
    const item = this.target(
      index,
      "task",
      action.reference,
      status && ((task) => task.kind === "task" && task.status !== status),
    );
    if (item.kind !== "task") throw unclear();
    const title = this.exact(action.title);
    // « Termine Devis du 19 janvier » désigne la tâche, sans changer sa date.
    const moves = action.due_date || !(title || status || priority);
    const due_date =
      action.due_date === null && words.dropsDate(clause)
        ? null
        : moves
          ? this.date(index, action.due_date)
          : undefined;
    const fields = {
      ...(title && { title: capital(title) }),
      ...(status && status !== item.status && { status }),
      ...(priority && { priority }),
      ...(due_date !== undefined && { due_date }),
    };
    if (!Object.keys(fields).length)
      throw status
        ? refuse(
            `« ${item.title} » est déjà ${status === "done" ? "terminée" : "ouverte"}.`,
          )
        : new Unsure(`Que veux-tu changer à « ${item.title} » ?`, "date");
    this.change(item, action.name, fields);
    this.steps.push(taskChanges(fields, item.title));
  }

  private createNote(action: Of<"create_note">) {
    if (!words.asksNote(this.scene.said)) throw unclear();
    const body = this.exact(action.body) ?? "";
    // Sans titre prononcé, les premiers mots du texte en tiennent lieu.
    const named = plain(action.title ?? "") !== "note" || !body;
    const given =
      named && action.title && verbatim(this.scene.text, action.title);
    const [opening] = body.split("\n");
    const short =
      opening.length > 60
        ? opening.slice(0, 60).replace(/\s+\S*$/, "")
        : opening;
    const title = capital(given || short);
    if (!title.trim()) throw new Unsure("Que veux-tu noter ?", "name");
    this.writes.push({ action: { name: action.name, title, body } });
    this.steps.push(`Note « ${title} » enregistrée.`);
  }
  private updateNote(index: number, action: Of<"update_note">): void {
    const { append, body } = action;
    const { notes } = this.scene.space;
    const exists = (name: string) =>
      notes.some((note) => plain(note.title) === plain(name));
    // « Ma liste d'épicerie » désigne aussi la note « Épicerie ».
    const short =
      /^(?:ma |la |notre )?liste (?:d['\u2019]|de |des |du )(.+)$/i.exec(
        action.reference.trim(),
      )?.[1];
    const reference =
      short && !exists(action.reference) ? short : action.reference;
    // « Prends une note Essais » : le modèle la croit parfois déjà écrite.
    const fresh =
      /\b(?:prends|cree|nouvelle|ajoute (?:une|la)) (?:une |en )?note\b/.test(
        this.text,
      );
    // Une liste se crée avec son premier article.
    const started = append && /\bliste\b/.test(plain(action.reference));
    const missing = reference !== "@last" && !exists(reference);
    if (missing && !action.title && (fresh || started))
      return this.createNote({
        name: "create_note",
        title: reference,
        body: append || body,
      });
    const item = this.target(index, "note", reference);
    if (item.kind !== "note") throw unclear();
    const given = this.exact(action.title);
    const title = given && capital(given);
    const text = this.exact(append || body);
    if (!title && !text)
      throw new Unsure(`Que veux-tu ajouter à « ${item.title} » ?`, "name");
    // Effacer un texte demande un verbe clair. Sinon, la note est complétée.
    const replace =
      !append &&
      /\b(?:remplace|change|modifie|corrige|reecris)\b/.test(plain(this.bare));
    this.change(item, action.name, {
      ...(title && { title }),
      ...(text && (replace ? { body: text } : { append: text })),
    });
    const name = `« ${title ?? item.title} »`;
    if (title) this.steps.push(`« ${item.title} » devient ${name}.`);
    if (text)
      this.steps.push(
        replace
          ? `Le texte de ${name} est remplacé.`
          : `Ajouté à la note ${name}.`,
      );
  }

  private addExpense(index: number, action: Of<"add_expense">) {
    const { today, said } = this.scene;
    if (
      /^(?:ok )?(?:nova,? )?(?:paie|paye|règle|vire|transfère)(?= )/i.test(said)
    )
      throw refuse("NOVA ne fait aucun paiement. Aucune dépense ajoutée.");
    const label = this.label(action.label);
    const amount_cents = this.amount(
      index,
      action.amount,
      label
        ? `Quel est le montant pour « ${label} » ?`
        : "Quel est le montant de la dépense ?",
    )!;
    if (!label)
      throw new Unsure(
        `À quoi correspond la dépense de ${money(amount_cents)} ?`,
        "name",
      );
    const spent_on = this.date(index, action.date, "past") ?? today;
    if (spent_on > today)
      throw new Unsure(
        "Une dépense se note une fois payée. Quelle est la date du paiement ?",
        "date",
      );
    this.writes.push({
      action: {
        name: action.name,
        label,
        amount_cents,
        spent_on,
        ...this.category(action.category),
      },
    });
    const until = shiftDay(spent_on, 1);
    this.view = { of: "expenses", from: spent_on, until };
    this.steps.push(
      `Dépense « ${label} » de ${money(amount_cents)} ajoutée` +
        (spent_on === today ? "." : ` pour ${nameDay(spent_on, today)}.`),
    );
  }
  /** « Essence et lave-auto » : chaque nom a été dit, le « et » est ajouté ici. */
  private label(value: string | undefined) {
    if (!value?.trim()) return;
    const whole = verbatim(this.scene.text, value);
    if (whole) return capital(whole);
    const parts = value.split(/, | et /).map((part) => this.exact(part)!);
    return capital(list(parts));
  }
  private updateExpense(index: number, action: Of<"update_expense">) {
    const item = this.target(index, "expense", action.reference);
    if (item.kind !== "expense") throw unclear();
    const label = this.label(action.label);
    const amount_cents = this.amount(index, action.amount);
    // « Corrige mon taxi d'hier à 15 $ » : hier désigne la dépense.
    const date =
      action.date || !(label || amount_cents)
        ? this.date(index, action.date, "past")
        : undefined;
    const fields = {
      ...(label && plain(label) !== plain(item.label) && { label }),
      ...(amount_cents && { amount_cents }),
      ...(date && date !== item.spent_on && { spent_on: date }),
      ...this.category(action.category),
    };
    if (!Object.keys(fields).length)
      throw new Unsure(
        `Que veux-tu corriger pour « ${item.label} » ?`,
        "amount",
      );
    this.change(item, action.name, fields);
    const day = fields.spent_on ?? item.spent_on;
    this.view = { of: "expenses", from: day, until: shiftDay(day, 1) };
    const name = `« ${fields.label ?? item.label} »`;
    if (fields.label) this.steps.push(`« ${item.label} » devient ${name}.`);
    if (fields.amount_cents)
      this.steps.push(`${name} passe à ${money(fields.amount_cents)}.`);
    if (fields.spent_on)
      this.steps.push(`${name} est datée du ${longDate(fields.spent_on)}.`);
    if (fields.category)
      this.steps.push(`${name} est classée dans « ${fields.category} ».`);
  }

  private createEvent(index: number, action: Of<"create_event">) {
    const { today, now } = this.scene;
    const found = this.exact(action.title);
    if (!found) throw new Unsure("Quel est le titre du rendez-vous ?", "name");
    const title = capital(found);
    const day = this.date(index, action.date);
    // « Le souper de samedi » : le jour n'est dit que dans le titre.
    const inside = day ? undefined : days(found, today)[0];
    if (inside && !inside.between)
      throw new Unsure(
        `« ${title} », c'est bien pour le ${longDate(inside.date)} ?`,
        "date",
        "le " + longDate(inside.date),
      );
    const { start, end, length } = this.hours(index, action);
    if (!start)
      throw new Unsure(
        `À quelle heure commence « ${title} »` +
          (day ? ` ${nameDay(day, today)} ?` : " ?"),
      );
    const date = day ?? today;
    const from = instant(date, start);
    if (!day && from < now)
      throw new Unsure(
        `Quel jour pour « ${title} » à ${hour(start)} ?`,
        "date",
      );
    const until = end
      ? bounds(date, start, end).until
      : from + minutes(length ?? 30);
    const { starts_at, ends_at } = this.book(title, from, until);
    this.writes.push({
      action: { name: "create_event", title, starts_at, ends_at },
    });
    this.steps.push(
      `Rendez-vous « ${title} » ajouté ${nameDay(date, today)}, ` +
        `de ${slot({ starts_at, ends_at })}.`,
    );
    this.once(index);
  }
  private moveEvent(index: number, action: Of<"move_event">) {
    const { today, now } = this.scene;
    const item = this.target(
      index,
      "event",
      action.reference,
      (event) => event.kind === "event" && Date.parse(event.ends_at) >= now,
    );
    if (item.kind !== "event") throw unclear();
    const { title } = item;
    const before = inToronto(item.starts_at);
    const lasts = Date.parse(item.ends_at) - Date.parse(item.starts_at);
    const day = this.date(index, action.date);
    const { start, end, length, shift } = this.hours(index, action);
    if (!day && !start && shift === undefined)
      throw new Unsure(`Quand veux-tu placer « ${title} » ?`);
    const date = day ?? before.date;
    let from: number;
    let until: number;
    if (shift !== undefined) {
      from = instant(date, before.time) + minutes(shift);
      until = from + lasts;
    } else if (start && end && !day && start === before.time) {
      // « Déplace Atelier de 14 h à 16 h » quand Atelier commence à 14 h.
      from = instant(date, end);
      until = from + lasts;
    } else {
      from = instant(date, start ?? before.time);
      until =
        start && end
          ? bounds(date, start, end).until
          : from + (length ? minutes(length) : lasts);
    }
    const { starts_at, ends_at } = this.book(title, from, until, item.id);
    this.change(item, "update_event", { starts_at, ends_at });
    this.steps.push(
      `« ${title} » est déplacé ${nameDay(inToronto(starts_at).date, today)}, ` +
        `de ${slot({ starts_at, ends_at })}.`,
    );
  }
}

// Un bilan de la journée ne se limite pas aux tâches.
const wholeDay =
  /\b(?:bilan|portrait|resume[rz]?|programme|apercu|survol)\b.*\bjournee\b/;
/** La question que les mots posent vraiment, quand le modèle se trompe de rubrique. */
function asked(
  name: Question,
  said: string,
  alone: boolean,
): { name: Question; due?: boolean } {
  if (alone && wholeDay.test(said)) return { name: "get_day" };
  if (!/^(?:get_day|list_events|list_tasks)$/.test(name)) return { name };
  const things = /\b(?:taches?|rendez vous|agenda|bilan)\b/.test(said);
  if (!things && /\b(?:depenses?|depense|coute|total)\b/.test(said))
    return { name: "sum_expenses" };
  // « J'ai quoi demain ? » : les rendez-vous, et les tâches prévues ce jour-là.
  const loosely =
    /\b(?:quoi|quelque chose|de prevu|horaire|qu est ce que j ai|qu ai je)\b/;
  return !things && loosely.test(said)
    ? { name: "list_events", due: true }
    : { name };
}

const adding =
  /^(?:ok )?(?:nova )?(?:ajoute|rajoute|mets|inscris|enregistre|note|marque)\b.*\b(?:taches?|notes?|depenses?|agenda|rendez vous)\b/;
const outside =
  /\b(?:tou(?:te|s|tes)|courriel|texto|envoie|partage|paie|paye|achete|commande|appelle|compte|alarme|minuterie)\b/;
const dateWords =
  /\d|\b(?:jours?|journee|semaines?|mois|ans?|annees?|proch\w+|derni\w+|fin|debut|milieu|mi|avant|apres|ici|veille|lendemain|surlendemain|week|weekend|fds|noel|paques|halloween|toussaint|epiphanie|ascension|pentecote|action|saint\w*|st|fete\w*|conge\w*|vacances|ete|printemps|automne|hiver|relache|bientot|tard|tot|quand|lorsque|des|demain|hier|janv\w*|fevr\w*|mars|avr\w*|mai|juin|juil\w*|aout|sept\w*|oct\w*|nov\w*|dec\w*|(?:lun|mar|mercre|jeu|vendre|same)dis?|dimanches?)\b/;
const calendarly = (text: string) =>
  dateWords.test(
    digits(text).replace(/\b\d{1,2} ?h(?:eures?)?(?: ?\d{2})?\b/g, " "),
  );

const spending =
  /^(?:(?:ok|nova|bon|euh) )*(?:j ai|on a|je viens de) (?:paye|depense|achete|mis|separe|debourse)\b/;
const negated =
  /\b(?:efface|supprime|enleve|annule|retire|termine|touche|change|modifie|deplace|ajoute)s? (?:surtout )?(?:pas|rien)\b/;
const everything =
  /^(?:ok |nova )*(?:supprime|efface|enleve|annule|vide)\b.*\btou(?:s|t|tes)\b/;
const balance =
  /\b(?:solde|compte bancaire)\b|\breste(?: t)?(?: il)?\b.*\b(?:argent|sous|piastres?|dollars?|budget)\b/;

const booking =
  /^(?:(?:ok|nova|euh) )*(?:mets|met|ajoute|inscris|note|planifie|cedule|marque)\b/;
/** Le modèle confond parfois les rubriques : le nom dit et ses valeurs tranchent. */
function reroute(plan: Plan, { space, period, said, today }: Scene): Plan {
  if (plan.decision !== "executer") return plan;
  const holds = (kind: Kind, reference: string) =>
    itemsOf(kind, space, period).some(
      (item) => plain(titleOf(item)) === plain(reference),
    );
  const like = (kind: Kind, reference: string) =>
    itemsOf(kind, space, period).some((item) =>
      words.covers(words.stems(titleOf(item)), words.stems(reference)),
    );
  const { times, shift } = hoursOf(said);
  const timed = times.length > 0;
  const date = days(said, today)[0]?.date;
  const actions = plan.actions.map((action): Intent => {
    // « Reporte l'appel au garage à vendredi » n'a pas de montant : c'est une tâche.
    if (action.name === "update_expense" && action.reference !== "@last") {
      const { reference } = action;
      const lost = !like("expense", reference) && !amounts(said).cents.length;
      if (lost && like("task", reference))
        return { name: "update_task", reference, due_date: date };
      if (lost && like("event", reference))
        return { name: "move_event", reference };
      return action;
    }
    if (action.name !== "update_task" && action.name !== "move_event")
      return action;
    const { reference } = action;
    // « Mets le party de bureau mardi à 17 h » : rien à déplacer, donc à créer.
    if (
      booking.test(plain(said)) &&
      reference !== "@last" &&
      date &&
      timed &&
      shift === undefined &&
      !like("event", reference) &&
      !like("task", reference)
    ) {
      const { start, end } = action.name === "move_event" ? action : {};
      return { name: "create_event", title: reference, date, start, end };
    }
    const task = holds("task", reference);
    if (task === holds("event", reference)) return action;
    if (action.name === "move_event")
      return task
        ? { name: "update_task", reference, due_date: action.date }
        : action;
    return !task && (action.due_date || timed)
      ? { name: "move_event", reference, date: action.due_date ?? undefined }
      : action;
  });
  return { ...plan, actions };
}

/** La cible d'une suppression. L'écran la nomme toujours avant d'effacer. */
function doomed(
  { kind, reference }: Extract<Plan, { decision: "confirmer" }>,
  scene: Scene,
): Resolution {
  const { said, space, period, fixed } = scene;
  const holders = everyKind.filter((other) =>
    itemsOf(other, space, period).some(
      (item) => plain(titleOf(item)) === plain(reference),
    ),
  );
  const real = holders.length === 1 ? holders[0] : kind;
  const { none } = kinds[real];
  const chosen = itemsOf(real, space, period).find(({ id }) => id === fixed[0]);
  if (chosen) return { kind: "target", item: chosen };
  const found = find(scene, real, reference, said, { removing: true });
  if ("none" in found) throw unclear(none);
  if ("item" in found) return { kind: "target", item: found.item };
  const { items } = found;
  return { kind: "choice", index: 0, message: whichOf(real, items), items };
}

/** Ce qui se décide avec les mots seuls, avant de regarder la proposition. */
function plainly(scene: Scene, proposal: Plan): Resolution | Plan | undefined {
  const struck = strike(scene);
  if (struck) return struck;
  const done = finished(scene);
  if (done?.item) {
    const actions: Intent[] = [
      { name: "update_task", reference: titleOf(done.item), status: "done" },
    ];
    const fixed = { 0: done.item.id };
    return new Resolver({ ...scene, fixed }, actions, true).run();
  }
  if (done) {
    const { items } = done;
    return { kind: "choice", index: 0, message: whichOf("task", items), items };
  }
  const missed =
    proposal.decision === "refuser" ||
    proposal.decision === "preciser" ||
    onlyReads(proposal);
  const known =
    lookUp(scene, proposal) ??
    removal(scene) ??
    (missed ? (spent(scene.said) ?? counted(scene.said)) : undefined);
  // « J'ai fini les courses », sans tâche de ce nom : ce n'est pas une question.
  if (!known && onlyReads(proposal) && alreadyDone(scene.said))
    if (!amounts(scene.said).cents.length && !questioning.test(scene.said))
      throw unclear(kinds.task.none);
  return known;
}
const questioning =
  /\b(?:combien|quand|quoi|quels?|quelles?|est-ce|o\u00f9)\b|\?/i;
const onlyReads = (plan: Plan) =>
  plan.decision === "executer" &&
  plan.actions.every(
    (action) => isReading(action) || action.name === "navigate",
  );
/** « Combien j'ai mis chez Maxi » : une seule question, même si le modèle en voit deux. */
const single = (plan: Plan, text: string): Plan =>
  plan.decision === "executer" && onlyReads(plan) && !joined.test(text)
    ? { ...plan, actions: plan.actions.slice(0, 1) }
    : plan;
const joined = /\b(?:et|puis|pis|ensuite|aussi|avec)\b/;

/**
 * Le modèle propose, ce module décide. Il résout les noms en identifiants, vérifie
 * chaque valeur dans la demande et suspend tout le lot à la moindre ambiguïté.
 */
export function resolve(proposal: Plan, scene: Scene): Resolution {
  const text = plain(scene.said);
  let resolver: Resolver | undefined;
  try {
    if (negated.test(text)) throw refuse("D'accord, je ne touche à rien.");
    if (everything.test(text))
      throw refuse("Je supprime une ligne à la fois. Aucune modification.");
    if (balance.test(text))
      throw refuse("Je connais tes dépenses, pas ton solde.");
    const idea = single(proposal, text);
    const alone =
      idea.decision !== "executer" ||
      idea.actions.length === 1 ||
      !joined.test(text);
    const simple = alone ? plainly(scene, idea) : undefined;
    if (simple && !("decision" in simple)) return simple;
    const plan = simple ?? reroute(idea, scene);
    switch (plan.decision) {
      case "preciser":
        throw unclear();
      case "refuser":
        // Une demande de saisie mal comprise appelle une question, pas un refus.
        if (spending.test(text))
          throw unclear(
            "Dis-moi la dépense et son montant, par exemple « 12 $ de taxi ».",
          );
        if (adding.test(text) && !outside.test(text)) throw unclear();
        throw refuse(
          "Aucune modification. Je m'occupe de tes tâches, de tes notes, de tes dépenses et de ton agenda.",
        );
      case "confirmer":
        return doomed(plan, scene);
      case "executer":
        resolver = new Resolver(scene, plan.actions);
        return resolver.run();
    }
  } catch (error) {
    const index = resolver?.at ?? 0;
    if (error instanceof Unsure) {
      const { message, wants, yes } = error;
      return { kind: "ask", message, index, wants, yes };
    }
    if (!(error instanceof Stop)) throw error;
    const { outcome } = error;
    return outcome.kind === "ask" ? { ...outcome, index } : outcome;
  }
}
