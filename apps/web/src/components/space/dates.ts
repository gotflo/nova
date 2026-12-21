// Une journée est une date civile « AAAA-MM-JJ ». Les calculs se font en temps
// universel, pour qu'un changement d'heure n'ajoute ni n'enlève jamais un jour.
export type Span = { from: string; until: string };
export type Scale = "day" | "week" | "month";

const at = (date: string) => new Date(date + "T00:00:00Z");
const iso = (value: Date) => value.toISOString().slice(0, 10);
const write = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("fr-CA", { ...options, timeZone: "UTC" });
  // Le premier du mois s'écrit « 1er ».
  return (date: string) => format.format(at(date)).replace(/(^| )1(?= )/, "$11er");
};
export const formatDay = write({ dateStyle: "long" });
export const monthName = write({ month: "long" });
const weekday = write({ weekday: "short" });
export const shortWeekday = (date: string) => weekday(date).replace(".", "");
export const dayNumber = (date: string) => Number(date.slice(8));
const fullDay = write({ weekday: "long", day: "numeric", month: "long" });
export const dayMonth = write({ day: "numeric", month: "long" });
const month = write({ month: "long", year: "numeric" });

export function shift(date: string, count: number) {
  const value = at(date);
  value.setUTCDate(value.getUTCDate() + count);
  return iso(value);
}
const monday = (date: string) => shift(date, -((at(date).getUTCDay() + 6) % 7));
const firstOfMonth = (date: string, months = 0) => {
  const value = at(date.slice(0, 8) + "01");
  value.setUTCMonth(value.getUTCMonth() + months);
  return iso(value);
};
export const lengthOf = ({ from, until }: Span) =>
  Math.round((at(until).getTime() - at(from).getTime()) / 86_400_000);
export const daysOf = (span: Span) =>
  Array.from({ length: lengthOf(span) }, (_, index) => shift(span.from, index));

export function spanOf(scale: Scale, date: string): Span {
  switch (scale) {
    case "day":
      return { from: date, until: shift(date, 1) };
    case "week":
      return { from: monday(date), until: shift(monday(date), 7) };
    case "month":
      return { from: firstOfMonth(date), until: firstOfMonth(date, 1) };
  }
}
/** Une période demandée à la voix peut ne suivre aucune des trois échelles. */
export function scaleOf(span: Span) {
  return (["day", "week", "month"] as const).find(
    (scale) =>
      spanOf(scale, span.from).from === span.from && spanOf(scale, span.from).until === span.until,
  );
}
export function move(span: Span, step: 1 | -1): Span {
  if (scaleOf(span) === "month") return spanOf("month", firstOfMonth(span.from, step));
  const days = lengthOf(span) * step;
  return { from: shift(span.from, days), until: shift(span.until, days) };
}

/** Regroupe une liste déjà triée, sans changer son ordre. */
export function byDate<T>(items: T[], dateOf: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const date = dateOf(item);
    groups.set(date, [...(groups.get(date) ?? []), item]);
  }
  return groups;
}
/** Nom des boutons qui avancent ou reculent d'une période. */
export const turns = (span: Span) =>
  ({
    day: ["Jour précédent", "Jour suivant"],
    week: ["Semaine précédente", "Semaine suivante"],
    month: ["Mois précédent", "Mois suivant"],
    free: ["Période précédente", "Période suivante"],
  })[scaleOf(span) ?? "free"];

const capital = (text: string) => text.charAt(0).toLocaleUpperCase("fr-CA") + text.slice(1);
const year = (date: string, today: string) =>
  date.slice(0, 4) === today.slice(0, 4) ? "" : " " + date.slice(0, 4);

export function nameDay(date: string, today: string) {
  if (date === today) return "Aujourd'hui";
  if (date === shift(today, 1)) return "Demain";
  if (date === shift(today, -1)) return "Hier";
  return capital(fullDay(date)) + year(date, today);
}
export function nameSpan(span: Span, today: string) {
  switch (scaleOf(span)) {
    case "day":
      return nameDay(span.from, today);
    case "week":
      if (span.from === spanOf("week", today).from) return "Cette semaine";
      return `Semaine du ${dayMonth(span.from)}${year(span.from, today)}`;
    case "month":
      return capital(month(span.from));
    default: {
      const last = shift(span.until, -1);
      return `Du ${dayMonth(span.from)} au ${dayMonth(last)}${year(last, today)}`;
    }
  }
}

// La journée du serveur suit l'heure de l'Est, quel que soit le réglage de l'appareil.
const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** Date, heure « 14:30 » et minutes depuis minuit, à l'heure de l'Est. */
export function inEastern(value: Date | string) {
  const parts = Object.fromEntries(
    eastern.formatToParts(new Date(value)).map(({ type, value: text }) => [type, text]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}
