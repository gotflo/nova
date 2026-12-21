import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amounts,
  days,
  digits,
  hoursOf,
  instants,
  inToronto,
  period,
  verbatim,
} from "../src/french.ts";

// Vendredi 15 janvier 2027, le jour du corpus de recette.
const today = "2027-01-15";

test("les nombres en lettres deviennent des chiffres", () => {
  for (const [said, expected] of [
    ["dix-huit heures trente", "18 heures 30"],
    ["vingt et un", "21"],
    ["soixante et onze", "71"],
    ["soixante-quinze", "75"],
    ["quatre-vingts", "80"],
    ["quatre-vingt-dix-sept", "97"],
    ["deux cents dollars", "200 dollars"],
    ["trois cent quarante-deux", "342"],
    ["mille deux cent cinquante", "1250"],
    ["neuf avril deux mille vingt-sept", "9 avril 2027"],
  ])
    assert.equal(digits(said), expected, said);
});

test("R14 à R16 : montants en cents, sans arrondi ni devise étrangère", () => {
  for (const [said, cents] of [
    [
      "Ajoute 12,50 dollars pour le déjeuner et 3,50 dollars pour le métro",
      [1250, 350],
    ],
    ["douze dollars et cinquante sous pour le taxi", [1250]],
    ["Corrige la dépense Taxi à 10,90 $", [1090]],
    ["Corrige la dépense Taxi à 10.90$", [1090]],
    ["un café à $4.05", [405]],
    ["douze dollars cinquante", [1250]],
    ["12 $ 50 de taxi", [1250]],
    ["cinq dollars cinq cents", [505]],
    ["soixante-quinze sous", [75]],
    ["vingt piastres", [2000]],
    ["1 250,50 $ de loyer", [125050]],
    ["mille deux cents dollars", [120000]],
    ["15 $ le 16 janvier", [1500]],
    ["15 $ 16 janvier", [1500]],
    ["rencontre à 12 h 50", []],
  ] as const)
    assert.deepEqual(amounts(said).cents, cents, said);
  for (const said of [
    "0 $",
    "-5 $",
    "moins cinq dollars",
    "12,505 $",
    "3,5 sous",
  ])
    assert.equal(amounts(said).broken, true, said);
  for (const said of [
    "Ajoute 20 dollars américains",
    "20 $ US",
    "20 USD",
    "15 euros de livres",
    "15 €",
  ])
    assert.equal(amounts(said).foreign, true, said);
  assert.equal(amounts("20 $ pour un livre").foreign, false);
});

test("dates prononcées à partir du vendredi 15 janvier 2027", () => {
  for (const [said, expected] of [
    ["demain à 14 h", ["2027-01-16"]],
    ["après-demain", ["2027-01-17"]],
    ["avant-hier", ["2027-01-13"]],
    ["hier", ["2027-01-14"]],
    ["aujourd'hui", ["2027-01-15"]],
    ["ce soir", ["2027-01-15"]],
    ["samedi 16 janvier", ["2027-01-16"]],
    ["le 9 avril 2027 de 15 h à 16 h", ["2027-04-09"]],
    ["le neuf avril", ["2027-04-09"]],
    ["le 3 janvier", ["2028-01-03"]],
    ["le 1er février", ["2027-02-01"]],
    ["lundi", ["2027-01-18"]],
    ["jeudi prochain", ["2027-01-21"]],
    ["vendredi prochain", ["2027-01-22"]],
    ["mercredi dernier", ["2027-01-13"]],
    ["dans trois jours", ["2027-01-18"]],
    ["dans une semaine", ["2027-01-22"]],
    ["dans un mois", ["2027-02-15"]],
    ["reporte-la au 19", ["2027-01-19"]],
    ["le 12", ["2027-02-12"]],
    ["le 2027-04-09", ["2027-04-09"]],
    ["le 31 février", []],
    ["de 14 h à 16 h", []],
    ["demain puis le 18 janvier", ["2027-01-16", "2027-01-18"]],
  ] as const)
    assert.deepEqual(
      days(said, today).map((day) => day.date),
      expected,
      said,
    );
  // Une dépense regarde vers l'arrière.
  for (const [said, expected] of [
    ["lundi", "2027-01-11"],
    ["le 3 janvier", "2027-01-03"],
    ["le 20 décembre", "2026-12-20"],
    ["le 20", "2026-12-20"],
    ["il y a deux jours", "2027-01-13"],
  ])
    assert.equal(days(said, today, "past")[0].date, expected, said);
  assert.deepEqual(days("vendredi à 16 h", today), [
    { date: "2027-01-22", between: ["2027-01-15", "2027-01-22"] },
  ]);
  assert.deepEqual(days("vendredi 16 janvier", today), [
    { date: "2027-01-16", between: ["2027-01-16"] },
  ]);
});

test("heures, plages, durées et décalages", () => {
  const at = (said: string) => hoursOf(said).times.map((time) => time.at);
  for (const [said, expected] of [
    ["de 18 heures à 19 heures", ["18:00", "19:00"]],
    ["de 15h30 à 17h", ["15:30", "17:00"]],
    ["à neuf heures et quart", ["09:15"]],
    ["à dix heures moins quart", ["09:45"]],
    ["à 9 h 15", ["09:15"]],
    ["à 14:30", ["14:30"]],
    ["de midi à 13 h", ["12:00", "13:00"]],
    ["midi et demi", ["12:30"]],
    ["de 23 h à minuit", ["23:00", "00:00"]],
    ["à 3 heures de l'après-midi", ["15:00"]],
    ["de 2 h à 4 h de l'après-midi", ["14:00", "16:00"]],
    ["demain soir à 7 heures", ["19:00"]],
    ["cet après-midi à 2 h", ["14:00"]],
    ["à 7 h du matin", ["07:00"]],
    ["l'après-midi", []],
    ["à 25 h", []],
    ["à 9 h 75", []],
  ] as const)
    assert.deepEqual(at(said), expected, said);
  assert.equal(hoursOf("de 15 h à 16 h").range, true);
  assert.equal(hoursOf("entre 15 h et 16 h").range, true);
  assert.equal(hoursOf("à 15 h et à 16 h").range, false);
  assert.deepEqual(hoursOf("à 3 h").times, [{ at: "03:00", vague: true }]);
  assert.equal(hoursOf("à 3 h du matin").times[0].vague, false);
  for (const [said, durations, shift] of [
    ["d'une heure plus tard", [60], 60],
    ["décale-le d'une heure", [60], 60],
    ["avance-le de 30 minutes", [30], -30],
    ["une demi-heure plus tôt", [30], -30],
    ["pendant deux heures", [120], undefined],
    ["pendant une heure et demie", [90], undefined],
    ["durée de 45 minutes", [45], undefined],
    ["trois quarts d'heure", [45], undefined],
  ] as const) {
    const read = hoursOf(said);
    assert.deepEqual(read.durations, durations, said);
    assert.equal(read.shift, shift, said);
    assert.deepEqual(read.times, [], said);
  }
});

test("R17 : heures de Toronto, y compris les deux changements d'heure", () => {
  assert.deepEqual(instants("2027-01-16", "18:00"), [
    "2027-01-16T23:00:00.000Z",
  ]);
  assert.deepEqual(instants("2027-07-16", "18:00"), [
    "2027-07-16T22:00:00.000Z",
  ]);
  assert.deepEqual(instants("2027-03-14", "02:30"), []);
  assert.equal(instants("2027-11-07", "01:30").length, 2);
  assert.deepEqual(inToronto("2027-01-16T03:45:00Z"), {
    date: "2027-01-15",
    time: "22:45",
  });
});

test("périodes civiles des totaux et des listes", () => {
  for (const [said, from, until] of [
    ["cette semaine", "2027-01-11", "2027-01-18"],
    ["la semaine dernière", "2027-01-04", "2027-01-11"],
    ["la semaine prochaine", "2027-01-18", "2027-01-25"],
    ["ce mois-ci", "2027-01-01", "2027-02-01"],
    ["le mois dernier", "2026-12-01", "2027-01-01"],
    ["en novembre", "2026-11-01", "2026-12-01"],
    ["en mars 2026", "2026-03-01", "2026-04-01"],
    ["cette année", "2027-01-01", "2028-01-01"],
  ]) {
    const { label: _, ...span } = period(said, today)!;
    assert.deepEqual(span, { from, until }, said);
  }
  assert.equal(period("en mars", today, "future")?.from, "2027-03-01");
  assert.equal(period("hier", today), undefined);
});

test("R12 : le texte d'origine est repris avec ses accents et ses lignes", () => {
  const said = "Note Épicerie avec le texte Pain,\nbleuets et sirop d'érable !";
  assert.equal(
    verbatim(said, "pain bleuets et sirop d erable"),
    "Pain,\nbleuets et sirop d'érable",
  );
  assert.equal(
    verbatim(said, "Pain, bleuets et sirop d'érable!"),
    "Pain,\nbleuets et sirop d'érable !",
  );
  assert.equal(verbatim(said, "fromage"), undefined);
  assert.equal(verbatim("Un œuf à 4 $.", "œuf à 4 $"), "œuf à 4 $");
});
