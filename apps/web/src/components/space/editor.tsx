import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { Item, Manual, Space } from "@/auth/client";
import { Modal } from "@/components/modal";
import { inEastern } from "./dates";
import styles from "./space.module.css";

export type Task = Space["tasks"][number];
export type Note = Space["notes"][number];
export type Expense = Space["expenses"][number];
export type Appointment = Space["events"][number];

type Values =
  | { kind: "task"; item?: Task; title: string; due: string; priority: Task["priority"] }
  | { kind: "note"; item?: Note; title: string; body: string }
  | { kind: "expense"; item?: Expense; label: string; amount: string; date: string; category: string }
  | {
      kind: "event";
      item?: Appointment;
      title: string;
      date: string;
      start: string;
      end: string;
      /** Durée en minutes, gardée quand l'heure de début change. */
      length?: number;
    };
/** Ce que la personne est en train de saisir, tel qu'elle l'a tapé. */
export type Draft = Values & {
  /** Distingue deux fiches : la réponse de l'une ne ferme jamais l'autre. */
  key: string;
  /** Le même à chaque essai : une réponse perdue n'enregistre pas la fiche deux fois. */
  request: string;
  /** La saisie a commencé. Fermer la fiche la met alors de côté. */
  touched?: boolean;
  /** Ce qui a changé pendant la saisie. */
  notice?: string;
};
const blank = () => ({ key: crypto.randomUUID(), request: crypto.randomUUID() });
export const renew = (draft: Draft): Draft => ({ ...draft, request: crypto.randomUUID() });
/** La ligne a changé ailleurs, ou n'existe plus : la saisie continue sur ce qui reste. */
export const resume = (draft: Draft, item: Item | undefined): Draft =>
  ({
    ...renew(draft),
    item,
    touched: true,
    notice: item
      ? "Cette fiche a changé ailleurs entre-temps. Ta saisie est gardée : enregistre-la pour remplacer l'autre version."
      : "Cette fiche a été supprimée entre-temps. Ta saisie est gardée : tu peux l'ajouter de nouveau.",
  }) as Draft;

export const priorities = { high: "Élevée", normal: "Normale", low: "Basse" };
const unsorted = "Autre";
const usual = ["Épicerie", "Restaurant", "Transport", "Logement", "Santé", "Loisirs", "Cadeaux"];
const names: Record<Draft["kind"], [string, string, string]> = {
  task: ["Nouvelle tâche", "Modifier la tâche", "Créer la tâche"],
  note: ["Nouvelle note", "Modifier la note", "Ajouter"],
  expense: ["Nouvelle dépense", "Modifier la dépense", "Ajouter"],
  event: ["Nouveau rendez-vous", "Modifier le rendez-vous", "Ajouter"],
};

export const taskDraft = (item?: Task): Draft => ({
  ...blank(),
  kind: "task",
  item,
  title: item?.title ?? "",
  due: item?.due_date ?? "",
  priority: item?.priority ?? "normal",
});
export const noteDraft = (item?: Note): Draft => ({
  ...blank(),
  kind: "note",
  item,
  title: item?.title ?? "",
  body: item?.body ?? "",
});
export const expenseDraft = (date: string, item?: Expense): Draft => ({
  ...blank(),
  kind: "expense",
  item,
  label: item?.label ?? "",
  amount: item ? (item.amount_cents / 100).toFixed(2).replace(".", ",") : "",
  date: item?.spent_on ?? date,
  category: item && item.category !== unsorted ? item.category : "",
});
export function eventDraft(day: string, item?: Appointment): Draft {
  const start = item && inEastern(item.starts_at);
  const end = item && inEastern(item.ends_at);
  return {
    ...blank(),
    kind: "event",
    item,
    title: item?.title ?? "",
    date: start?.date ?? day,
    start: start?.time ?? "",
    end: end?.time ?? "",
    length: start && end && (end.minutes - start.minutes + 1440) % 1440,
  };
}

/** « 12,50 », « 12.5 » ou « 1 234 » deviennent des cents. Tout le reste est refusé. */
export function readCents(text: string) {
  const found = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s$]/g, ""));
  if (!found) return;
  return Number(found[1]) * 100 + Number((found[2] ?? "").padEnd(2, "0")) || undefined;
}
const halfHour = 30;
const minutesIn = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
function after(time: string, length: number) {
  const end = (minutesIn(time) + length) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

const years = { min: "2000-01-01", max: "2100-12-31" };
const outside = (date: string) => date < years.min || date > years.max;
/** Le premier champ à compléter, et quoi y mettre. */
function lacking(draft: Draft): [field: string, message: string] | undefined {
  const date = draft.kind === "task" ? draft.due : "date" in draft ? draft.date : undefined;
  switch (draft.kind) {
    case "expense":
      if (!draft.label.trim()) return ["name", "Écris à quoi correspond la dépense."];
      if (!readCents(draft.amount)) return ["amount", "Écris un montant comme 12,50."];
      break;
    default:
      if (!draft.title.trim()) return ["name", "Écris un titre."];
  }
  if (date === "" && draft.kind !== "task") return ["date", "Choisis une date."];
  if (date && outside(date)) return ["date", "Choisis une année entre 2000 et 2100."];
  if (draft.kind !== "event") return;
  if (!draft.start) return ["start", "Choisis l'heure de début."];
  if (draft.end === draft.start) return ["end", "La fin doit suivre le début."];
}

function toAction(draft: Draft): Manual | undefined {
  const target = draft.item && { id: draft.item.id, version: draft.item.version };
  switch (draft.kind) {
    case "task": {
      const title = draft.title.trim();
      const values = { title, due_date: draft.due || null, priority: draft.priority };
      if (!title) return;
      return target ? { name: "update_task", ...target, ...values } : { name: "create_task", ...values };
    }
    case "note": {
      const values = { title: draft.title.trim(), body: draft.body };
      if (!values.title) return;
      return target ? { name: "update_note", ...target, ...values } : { name: "create_note", ...values };
    }
    case "expense": {
      const amount_cents = readCents(draft.amount);
      const label = draft.label.trim();
      if (!label || !amount_cents || !draft.date) return;
      const category = draft.category.trim() || unsorted;
      const values = { label, amount_cents, spent_on: draft.date, category };
      return target
        ? { name: "update_expense", ...target, ...values }
        : { name: "add_expense", ...values };
    }
    case "event": {
      const title = draft.title.trim();
      const { date, start } = draft;
      if (!title || !date || !start) return;
      const values = { title, date, start, end: draft.end || after(start, halfHour) };
      return target
        ? { name: "update_event", ...target, ...values }
        : { name: "create_event", ...values };
    }
  }
}

export function Editor({
  draft,
  change: update,
  save,
  remove,
  busy,
  close,
  error,
  categories = [],
}: {
  draft: Draft;
  change: (draft: Draft) => void;
  save: (action: Manual) => void;
  /** Absent pour une nouvelle fiche, ou quand la liste offre déjà la suppression. */
  remove?: () => void;
  busy: boolean;
  close: () => void;
  error?: string;
  categories?: string[];
}) {
  const id = useId();
  const [create, edit, add] = names[draft.kind];
  const [wrong, setWrong] = useState<[field: string, message: string]>();
  function change(next: Draft) {
    setWrong(undefined);
    update({ ...next, touched: true });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const inputs = [...event.currentTarget.elements].filter(
      (element) => element instanceof HTMLInputElement,
    );
    // Une date à moitié tapée arrive vide : elle ne doit pas passer pour une absence de date.
    const partial = inputs.find((input) => input.validity?.badInput);
    const missing = partial
      ? ([partial.name, "Complète cette valeur, ou efface-la."] as [string, string])
      : lacking(draft);
    setWrong(missing);
    if (missing) return inputs.find((input) => input.name === missing[0])?.focus();
    const action = toAction(draft);
    if (action) save(action);
  }
  /** Ce qui relie un champ à son message, s'il est en cause. */
  const about = (name: string) => ({
    name,
    "aria-invalid": wrong?.[0] === name || undefined,
    "aria-describedby": wrong?.[0] === name ? id + "-wrong" : undefined,
  });
  function field(label: string, input: ReactNode, hint?: string) {
    return (
      <label>
        {label}
        {input}
        {hint && <small>{hint}</small>}
      </label>
    );
  }
  function name(value: string, update: (value: string) => void, placeholder: string) {
    return (
      <input
        {...about("name")}
        type="text"
        autoComplete="off"
        required
        maxLength={300}
        value={value}
        onChange={(event) => update(event.target.value)}
        placeholder={placeholder}
      />
    );
  }
  function day(value: string, update: (value: string) => void, required = true) {
    return (
      <input
        {...about("date")}
        {...years}
        type="date"
        value={value}
        required={required}
        onChange={(event) => update(event.target.value)}
      />
    );
  }

  function fields() {
    switch (draft.kind) {
      case "task":
        return (
          <>
            {field(
              "Titre",
              name(draft.title, (title) => change({ ...draft, title }), "Relire le devis"),
            )}
            {field(
              "Échéance",
              day(draft.due, (due) => change({ ...draft, due }), false),
            )}
            {field(
              "Priorité",
              <select
                value={draft.priority}
                onChange={(event) =>
                  change({ ...draft, priority: event.target.value as Task["priority"] })
                }
              >
                {Object.entries(priorities).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>,
            )}
          </>
        );
      case "note":
        return (
          <>
            {field(
              "Titre",
              name(draft.title, (title) => change({ ...draft, title }), "Idées de cadeaux"),
            )}
            {field(
              "Texte",
              <textarea
                rows={8}
                maxLength={20000}
                value={draft.body}
                onChange={(event) => change({ ...draft, body: event.target.value })}
              />,
            )}
          </>
        );
      case "expense":
        return (
          <>
            {field(
              "Dépense",
              name(draft.label, (label) => change({ ...draft, label }), "Taxi"),
            )}
            <div className={styles.pair}>
              {field(
                "Montant",
                <input
                  {...about("amount")}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  maxLength={14}
                  placeholder="12,50"
                  value={draft.amount}
                  onChange={(event) => change({ ...draft, amount: event.target.value })}
                />,
                "En dollars canadiens.",
              )}
              {field(
                "Date",
                day(draft.date, (date) => change({ ...draft, date })),
              )}
            </div>
            {field(
              "Catégorie",
              <input
                type="text"
                autoComplete="off"
                maxLength={100}
                list={id}
                value={draft.category}
                onChange={(event) => change({ ...draft, category: event.target.value })}
              />,
              "Facultatif.",
            )}
            <datalist id={id}>
              {[...new Set([...categories.filter((value) => value !== unsorted), ...usual])].map(
                (value) => (
                  <option key={value} value={value} />
                ),
              )}
            </datalist>
          </>
        );
      case "event":
        return (
          <>
            {field(
              "Titre",
              name(draft.title, (title) => change({ ...draft, title }), "Café avec Léa"),
            )}
            {field(
              "Date",
              day(draft.date, (date) => change({ ...draft, date })),
            )}
            <div className={styles.pair + " " + styles.hours}>
              {field(
                "Début",
                <input
                  {...about("start")}
                  type="time"
                  required
                  value={draft.start}
                  onChange={({ target: { value: start } }) => {
                    const end = start && draft.length ? after(start, draft.length) : draft.end;
                    change({ ...draft, start, end });
                  }}
                />,
              )}
              {field(
                "Fin",
                <input
                  {...about("end")}
                  type="time"
                  value={draft.end}
                  onChange={({ target: { value: end } }) => {
                    const whole = end && draft.start;
                    const length = whole
                      ? (minutesIn(end) - minutesIn(draft.start) + 1440) % 1440
                      : undefined;
                    change({ ...draft, end, length });
                  }}
                />,
                draft.end ? undefined : "30 minutes si tu ne précises pas.",
              )}
            </div>
          </>
        );
    }
  }

  return (
    <Modal title={draft.item ? edit : create} close={close}>
      <form onSubmit={submit} className={styles.fields} noValidate>
        {draft.notice && (
          <p role="status" className={styles.notice}>
            {draft.notice}
          </p>
        )}
        {fields()}
        {wrong ? (
          <p role="alert" id={id + "-wrong"}>
            {wrong[1]}
          </p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        <div className={styles.buttons}>
          {draft.item && remove && (
            <button
              type="button"
              className={"link danger " + styles.remove}
              aria-disabled={busy || undefined}
              onClick={() => !busy && remove()}
            >
              Supprimer
            </button>
          )}
          <button type="button" className="secondary" onClick={close}>
            Annuler
          </button>
          <button type="submit" className="primary" aria-disabled={busy || undefined}>
            {busy ? "Enregistrement..." : draft.item ? "Enregistrer" : add}
          </button>
        </div>
      </form>
    </Modal>
  );
}
