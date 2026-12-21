import { inToronto, instants, plain, shiftDay } from "./french.ts";
import type { Wants } from "./scene.ts";
import { hour, longDate, slot as hoursOf } from "./wording.ts";

/** Une précision manque ou ne convient pas. Rien n'est écrit. */
export class Unsure extends Error {
  constructor(
    message: string,
    /** Le genre de réponse attendue. */
    readonly wants: Wants = "hour",
    /** Ce que « oui » veut dire, quand la question propose une valeur. */
    readonly yes?: string,
  ) {
    super(message);
  }
}

export type Busy = {
  id?: string;
  title: string;
  starts_at: string;
  ends_at: string;
};

export const minutes = (count: number) => count * 60_000;

/** L'heure locale doit exister une seule fois ce jour-là à Toronto. */
export function instant(date: string, time: string) {
  const found = instants(date, time);
  if (found.length === 1) return Date.parse(found[0]);
  throw new Unsure(
    found.length
      ? `${hour(time)} arrive deux fois le ${longDate(date)}, au retour à l'heure normale. Choisis une autre heure.`
      : `${hour(time)} n'existe pas le ${longDate(date)}, au passage à l'heure d'été. Choisis une autre heure.`,
  );
}

/** Bornes réelles d'un rendez-vous. « De 23 h à minuit » finit le lendemain. */
export function bounds(date: string, start: string, end: string) {
  const from = instant(date, start);
  const next = end <= start;
  const until = instant(next ? shiftDay(date, 1) : date, end);
  if (next && until - from > minutes(12 * 60))
    throw new Unsure("La fin doit venir après le début.");
  return { from, until };
}

/**
 * Deux rendez-vous contigus sont permis, jamais deux qui se chevauchent.
 * En cas de conflit, la prochaine place libre du même jour est proposée.
 */
export function place(
  events: Busy[],
  title: string,
  from: number,
  until: number,
  id?: string,
): Busy {
  const others = events
    .filter((event) => !id || event.id !== id)
    .map((event) => ({
      event,
      from: Date.parse(event.starts_at),
      until: Date.parse(event.ends_at),
    }))
    .sort((a, b) => a.from - b.from);
  const taken = others.find(
    (other) => other.from < until && other.until > from,
  );
  if (taken) {
    if (taken.from === from && plain(taken.event.title) === plain(title))
      throw new Unsure(
        `« ${taken.event.title} » est déjà à l'agenda, de ${hoursOf(taken.event)}. Aucune modification.`,
      );
    let free = taken.until;
    for (const other of others)
      if (other.from < free + until - from && other.until > free)
        free = other.until;
    const next = inToronto(new Date(free));
    const sameDay = next.date === inToronto(new Date(from)).date;
    throw new Unsure(
      `« ${title} » chevauche « ${taken.event.title} » (${hoursOf(taken.event)}). ` +
        (sameDay ? `La place suivante est libre à ${hour(next.time)}. ` : "") +
        "Choisis une autre heure.",
    );
  }
  return {
    id,
    title,
    starts_at: new Date(from).toISOString(),
    ends_at: new Date(until).toISOString(),
  };
}
