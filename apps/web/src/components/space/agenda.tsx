import { Plus } from "lucide-react";
import type { Space } from "@/auth/client";
import { Timeline, type Entry } from "@/components/day-sheet";
import {
  byDate,
  dayNumber,
  daysOf,
  inEastern,
  lengthOf,
  monthName,
  move,
  nameDay,
  nameSpan,
  scaleOf,
  shift,
  shortWeekday,
  spanOf,
  turns,
  type Span,
} from "./dates";
import type { Appointment } from "./editor";
import styles from "./space.module.css";
import { usePeriod } from "./use-period";

export function toEntry(event: Appointment): Entry {
  const start = inEastern(event.starts_at);
  const end = inEastern(event.ends_at);
  // L'heure de fin se lit à l'horloge : la nuit du changement d'heure compte 23 ou 25 heures.
  const nights = lengthOf({ from: start.date, until: end.date });
  return {
    id: event.id,
    title: event.title,
    start: start.minutes,
    end: end.minutes + nights * 1440,
  };
}

/** « Semaine précédente » s'écrit « Précédente » à côté des jours. */
const brief = (label: string) => {
  const word = label.split(" ")[1];
  return word.charAt(0).toUpperCase() + word.slice(1);
};

/** Un carnet ouvert : la semaine d'un côté, la journée choisie de l'autre. */
export function Agenda({
  space,
  span,
  setSpan,
  now,
  edit,
  expired,
}: {
  space: Space;
  span: Span;
  setSpan: (span: Span) => void;
  /** Minutes écoulées depuis minuit, à l'heure de l'Est. */
  now?: number;
  edit: (item?: Appointment) => void;
  expired: () => void;
}) {
  const today = space.day.date;
  const week = spanOf("week", span.from);
  // La semaine entière est lue, pour marquer les jours déjà pris.
  const whole = { from: week.from, until: week.until > span.until ? week.until : span.until };
  const { period, failed, retry } = usePeriod(whole, space, expired);
  const events = byDate(period?.events ?? [], (event) => inEastern(event.starts_at).date);
  const days = daysOf(span);
  const single = days.length === 1;
  const taken = days.filter((day) => events.has(day));
  const [before, after] = turns(single ? week : span);
  const open = (id: string) => edit(period?.events.find((event) => event.id === id));
  // Changer de semaine garde le même jour.
  const near = today >= week.from && today < week.until ? today : week.from;
  const turn = (step: 1 | -1) =>
    setSpan(single ? spanOf("day", shift(span.from, 7 * step)) : move(span, step));

  return (
    <div className={styles.spread}>
      <div>
        <div className={styles.top}>
          <h2>{nameSpan(span, today)}</h2>
          <button className="primary" onClick={() => edit()}>
            <Plus size={18} />
            <span>
              Nouveau<span className={styles.wide}> rendez-vous</span>
            </span>
          </button>
        </div>
        <div className={styles.week} role="group" aria-label={nameSpan(week, today)}>
          {daysOf(week).map((day) => {
            const count = events.get(day)?.length ?? 0;
            return (
              <button
                key={day}
                aria-pressed={days.includes(day)}
                aria-current={day === today ? "date" : undefined}
                data-taken={count > 0 || undefined}
                onClick={() => setSpan(spanOf("day", day))}
              >
                <small>{shortWeekday(day)}</small> <b>{dayNumber(day)}</b>{" "}
                <span className="sr-only">
                  {monthName(day) + (count ? `, ${count} rendez-vous` : "")}
                </span>
              </button>
            );
          })}
        </div>
        <div className={styles.turn}>
          <button className="link" aria-label={before} onClick={() => turn(-1)}>
            {brief(before)}
          </button>
          <button className="link" aria-label={after} onClick={() => turn(1)}>
            {brief(after)}
          </button>
          <button
            className="link"
            aria-label="Toute la semaine"
            aria-pressed={scaleOf(span) === "week"}
            onClick={() => setSpan(scaleOf(span) === "week" ? spanOf("day", near) : week)}
          >
            Semaine
          </button>
          <button
            className="link"
            aria-label="Aujourd'hui dans l'agenda"
            onClick={() => setSpan(spanOf("day", today))}
          >
            Aujourd'hui
          </button>
        </div>
      </div>
      <div className={styles.page} aria-busy={!period && !failed}>
        {failed && <Unread retry={retry} stale={!!period} />}
        {failed && !period ? null : !period ? (
          <p className="quiet">Lecture de l'agenda...</p>
        ) : single || !taken.length ? (
          <Timeline
            events={(events.get(span.from) ?? []).map(toEntry)}
            now={single && span.from === today ? now : undefined}
            empty={
              single
                ? span.from === today
                  ? "Aucun rendez-vous aujourd'hui."
                  : "Aucun rendez-vous ce jour-là."
                : "Aucun rendez-vous sur cette période."
            }
            open={open}
          />
        ) : (
          taken.map((day) => (
            <section key={day}>
              <h3>{nameDay(day, today)}</h3>
              <Timeline
                events={events.get(day)!.map(toEntry)}
                now={day === today ? now : undefined}
                open={open}
              />
            </section>
          ))
        )}
        <p className={"quiet " + styles.zone}>Heure de l'Est</p>
      </div>
    </div>
  );
}

export function Unread({ retry, stale }: { retry: () => void; stale: boolean }) {
  return (
    <div role="alert" className={styles.unread}>
      <p>
        {stale
          ? "Cette liste n'a pas pu être relue. Un changement récent y manque peut-être."
          : "Cette période n'a pas pu être lue. Vérifie ta connexion."}
      </p>
      <button className="link" onClick={retry}>
        Réessayer
      </button>
    </div>
  );
}
