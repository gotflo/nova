import type { ReactNode } from "react";
import type { Section } from "@nova/contracts";
import { titles } from "@/demo/commands";
import { sectionIcons } from "./icons";

export type Entry = { id: string; title: string; start: number; end: number };
export type Todo = { id: string; title: string; done: boolean; due?: string };
export type Spending = { id: string; label: string; cents: number };
export type Day = {
  tasks: Todo[];
  events: Entry[];
  expenses: Spending[];
  total: number;
  note?: { title: string; body: string };
};

const amount = new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (cents: number) => amount.format(cents / 100) + "\u00a0$";

/** Les heures sont des minutes depuis minuit. 870 s'écrit « 14 h 30 ». */
export function hour(minutes: number) {
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60) % 24}\u00a0h${rest ? "\u00a0" + String(rest).padStart(2, "0") : ""}`;
}
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function Timeline({
  events,
  now,
  empty = "Aucun rendez-vous aujourd'hui.",
  open,
}: {
  events: Entry[];
  now?: number;
  empty?: string;
  open?: (id: string) => void;
}) {
  if (!events.length) return <p className="quiet">{empty}</p>;
  const marker = now === undefined ? -1 : events.filter((event) => event.start <= now).length;
  const present = now !== undefined && (
    <li className="present" key="present">
      <time dateTime={clock(now)}>{hour(now)}</time>
      <span>Maintenant</span>
    </li>
  );
  return (
    <ol className="timeline">
      {marker === 0 && present}
      {events.map((event, index) => [
        <li key={event.id} data-past={(now !== undefined && event.end <= now) || undefined}>
          <time dateTime={clock(event.start)}>{hour(event.start)}</time>
          <span>
            {open ? (
              <button onClick={() => open(event.id)} aria-label={"Modifier " + event.title}>
                {event.title}
              </button>
            ) : (
              event.title
            )}{" "}
            <small>jusqu'à {hour(event.end)}</small>
          </span>
        </li>,
        marker === index + 1 && present,
      ])}
    </ol>
  );
}

export function Ledger({ expenses, total }: { expenses: Spending[]; total: number }) {
  return (
    <div className="receipt-shadow">
      <div className="receipt">
        {expenses.length ? (
          <ul className="ledger">
            {expenses.map((line) => (
              <li key={line.id}>
                <span>{line.label}</span>
                <b>{money(line.cents)}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet">Aucune dépense aujourd'hui.</p>
        )}
        <p className="ledger-total">
          <span>Total du jour</span>
          <strong>{money(total)}</strong>
        </p>
      </div>
    </div>
  );
}

export function Checklist({
  tasks,
  toggle,
  busy = false,
}: {
  tasks: Todo[];
  toggle: (id: string) => void;
  busy?: boolean;
}) {
  if (!tasks.length) return <p className="quiet">Rien à faire pour le moment.</p>;
  return (
    <div className="checklist">
      {tasks.map((task) => (
        <label key={task.id}>
          <input
            type="checkbox"
            checked={task.done}
            // Un champ désactivé perdrait le focus du clavier pendant l'enregistrement.
            aria-disabled={busy || undefined}
            onChange={() => !busy && toggle(task.id)}
          />
          <span>
            {task.title} {task.due && <small>{task.due}</small>}
          </span>
        </label>
      ))}
    </div>
  );
}

const brief = 5;
/** Une seule feuille pour toute la journée, au lieu d'une carte par rubrique. */
export function DaySheet({
  day,
  now,
  caption,
  open,
  toggle,
  busy,
}: {
  day: Day;
  now?: number;
  caption: string;
  open: (section: Section) => void;
  toggle: (id: string) => void;
  busy?: boolean;
}) {
  function part(section: Section, className: string, content: ReactNode) {
    const Icon = sectionIcons[section];
    return (
      <article className={className}>
        <h3>
          <button onClick={() => open(section)} aria-label={"Voir la rubrique " + titles[section]}>
            <Icon size={23} />
            <span>{titles[section]}</span>
          </button>
        </h3>
        {content}
      </article>
    );
  }
  const shown = day.tasks.slice(0, brief);
  const hidden = day.tasks.length - shown.length;
  // Une longue journée garde ce qui reste à venir, et laisse le reste à l'agenda.
  const ahead = day.events.filter((event) => now === undefined || event.end > now);
  const events = day.events.length > brief ? ahead.slice(0, brief) : day.events;
  const others = day.events.length - events.length;
  return (
    <section aria-labelledby="day-title">
      <div className="section-heading">
        <h2 id="day-title">Aujourd'hui</h2>
        <span>{caption}</span>
      </div>
      <div className="day">
        {part(
          "events",
          "day-events",
          <>
            <Timeline
              events={events}
              now={now}
              empty={others ? "Plus rien de prévu aujourd'hui." : undefined}
            />
            {others > 0 && (
              <p className="quiet">
                {others === 1 ? "Et un autre rendez-vous." : `Et ${others} autres rendez-vous.`}
              </p>
            )}
          </>,
        )}
        {part(
          "tasks",
          "day-tasks",
          <>
            <Checklist tasks={shown} toggle={toggle} busy={busy} />
            {hidden > 0 && (
              <p className="quiet">
                {hidden === 1 ? "Et une autre tâche." : `Et ${hidden} autres tâches.`}
              </p>
            )}
          </>,
        )}
        {part(
          "notes",
          "day-note",
          day.note ? (
            <div className="paper">
              <strong>{day.note.title}</strong>
              <p>{day.note.body}</p>
            </div>
          ) : (
            <p className="quiet">Aucune note pour le moment.</p>
          ),
        )}
        {part("expenses", "day-expenses", <Ledger expenses={day.expenses} total={day.total} />)}
      </div>
    </section>
  );
}
