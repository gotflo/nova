import { expect, it } from "vitest";
import { daysOf, inEastern, move, nameSpan, scaleOf, spanOf } from "./dates";
import { dueLabel } from "./tasks";

const today = "2026-12-20";

it("une semaine commence le lundi et un mois finit au premier du mois suivant", () => {
  expect(spanOf("week", today)).toEqual({ from: "2026-12-14", until: "2026-12-21" });
  expect(spanOf("week", "2026-12-21").from).toBe("2026-12-21");
  expect(spanOf("month", today)).toEqual({ from: "2026-12-01", until: "2027-01-01" });
  expect(daysOf(spanOf("month", "2028-02-10"))).toHaveLength(29);
});
it("reculer ou avancer garde l'échelle, même au changement d'année ou d'heure", () => {
  expect(move(spanOf("month", "2026-01-31"), -1)).toEqual({ from: "2025-12-01", until: "2026-01-01" });
  expect(move(spanOf("day", "2026-03-07"), 1).from).toBe("2026-03-08");
  expect(daysOf(spanOf("week", "2026-03-08"))).toHaveLength(7);
  expect(move({ from: "2026-12-01", until: "2026-12-11" }, 1)).toEqual({
    from: "2026-12-11",
    until: "2026-12-21",
  });
});
it("une période porte le nom que l'on dirait", () => {
  expect(nameSpan(spanOf("day", today), today)).toBe("Aujourd'hui");
  expect(nameSpan(spanOf("day", "2026-12-21"), today)).toBe("Demain");
  expect(nameSpan(spanOf("day", "2026-12-24"), today)).toBe("Jeudi 24 décembre");
  expect(nameSpan(spanOf("day", "2027-01-04"), today)).toBe("Lundi 4 janvier 2027");
  expect(nameSpan(spanOf("week", today), today)).toBe("Cette semaine");
  expect(nameSpan(spanOf("week", "2026-12-28"), today)).toBe("Semaine du 28 décembre");
  expect(nameSpan(spanOf("month", today), today)).toBe("Décembre 2026");
  const free = { from: "2026-12-01", until: "2026-12-11" };
  expect(scaleOf(free)).toBeUndefined();
  expect(nameSpan(free, today)).toBe("Du 1er décembre au 10 décembre");
});
it("les heures se lisent dans l'Est, avant et après le changement d'heure", () => {
  expect(inEastern("2026-12-21T04:30:00Z")).toEqual({
    date: "2026-12-20",
    time: "23:30",
    minutes: 1410,
  });
  expect(inEastern("2026-07-01T16:05:00Z").time).toBe("12:05");
});

it("une échéance ne dit l'année que si elle change", () => {
  const due = (date: string) => dueLabel(date, "2026-12-20").replace(/\s/g, " ");
  expect(due("2026-12-21")).toBe("Demain");
  expect(due("2026-12-23")).toBe("23 décembre");
  expect(due("2027-01-04")).toBe("4 janvier 2027");
});
