import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { connect, openBench, type Bench } from "./session.ts";

// Vendredi 15 janvier 2027, 9 h 05 à Toronto.
const clock = () => new Date("2027-01-15T14:05:00Z");
let bench: Bench;
before(async () => {
  bench = await openBench();
});
after(() => bench.close());
beforeEach(async () => {
  for (const table of ["tasks", "notes", "expenses", "events"])
    await bench.db.exec("delete from public." + table);
});

async function session() {
  let answer: unknown;
  let calls = 0;
  const opened = await connect(
    bench,
    async () => {
      calls++;
      return answer;
    },
    "b",
    clock,
  );
  const plan = (text: string, value: object) => {
    answer = value;
    return opened.ask(text);
  };
  return {
    ...opened,
    plan,
    calls: () => calls,
    say: (text: string, ...actions: object[]) =>
      plan(text, { decision: "executer", actions }),
    all: () => opened.period("2026-12-01", "2027-12-01"),
  };
}

test("les politesses, l'heure et la date se passent du modèle", async () => {
  const s = await session();
  const said = async (text: string) => (await s.ask(text)).message;
  assert.equal(await said("Merci Nova"), "Avec plaisir.");
  assert.match(await said("Bonjour"), /^Bonjour\./);
  assert.equal(await said("Quelle heure est-il ?"), "Il est 9 h 05.");
  assert.equal(
    await said("Quel jour sommes-nous ?"),
    "Nous sommes vendredi, le 15 janvier 2027.",
  );
  assert.match(await said("Que peux-tu faire ?"), /Je note tes tâches/);
  assert.equal(s.calls(), 0);
  // Une vraie demande qui commence par une politesse n'est pas avalée.
  await s.say("Merci, crée la tâche Devis", {
    name: "create_task",
    title: "Devis",
  });
  assert.equal(s.calls(), 1);
  assert.equal((await s.space()).tasks.length, 1);
});

test("« c'était plutôt 42 $ » corrige la dernière dépense, et rien d'autre", async () => {
  const s = await session();
  await s.say("J'ai mis 40 $ d'essence hier", {
    name: "add_expense",
    label: "essence",
    amount: 40,
  });
  const fixed = await s.ask("C'était plutôt 42 $");
  assert.equal(fixed.message, "« Essence » passe à 42,00 $.");
  assert.equal(s.calls(), 1);
  const { expenses } = await s.all();
  assert.deepEqual(
    expenses.map((item) => [item.amount_cents, item.spent_on]),
    [[4200, "2027-01-14"]],
  );
  // Une heure ne veut rien dire pour une dépense : la phrase va au modèle.
  await s.plan("Plutôt à 15 h", { decision: "refuser" });
  assert.equal(s.calls(), 2);
  assert.equal((await s.all()).total_cents, 4200);
});

test("« c'était plutôt 42 $ » sans dépense récente n'écrit rien", async () => {
  const s = await session();
  await s.plan("C'était plutôt 42 $", { decision: "refuser" });
  assert.equal((await s.all()).expenses.length, 0);
});

test("une question sans rapport n'est jamais prise pour la réponse attendue", async () => {
  const s = await session();
  const asked = await s.say("Mets un souper chez maman", {
    name: "create_event",
    title: "souper chez maman",
  });
  assert.equal(asked.decision, "preciser");
  const free = await s.say("Est-ce que je suis libre demain à 15 h ?", {
    name: "list_events",
  });
  assert.equal(free.message, "Oui, rien à l'agenda demain à 15 h.");
  assert.equal((await s.all()).events.length, 0);
});

test("la réponse attendue complète la demande sans rappeler le modèle", async () => {
  const s = await session();
  await s.say("Mets un souper chez maman demain", {
    name: "create_event",
    title: "souper chez maman",
  });
  const done = await s.ask("À 18 h");
  assert.match(done.message, /ajouté demain, de 18 h à 18 h 30/);
  assert.equal(s.calls(), 1);
});

test("une heure dite avec « planifie » va à l'agenda, même si le modèle propose une tâche", async () => {
  const s = await session();
  const reply = await s.say("Planifie Bilan mardi à 16 h", {
    name: "create_task",
    title: "Bilan",
  });
  assert.match(reply.message, /^Rendez-vous « Bilan » ajouté/);
  assert.equal((await s.space()).tasks.length, 0);
  // Le mot « tâche » est clair : elle reste une tâche.
  await s.say("Crée la tâche Appeler Léa mardi à 16 h", {
    name: "create_task",
    title: "Appeler Léa",
  });
  assert.equal((await s.space()).tasks.length, 1);
});

test("« j'ai fini » termine la tâche au lieu d'en créer une autre", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Sortir les poubelles" });
  const done = await s.say("J'ai fini de sortir les poubelles", {
    name: "create_task",
    title: "sortir les poubelles",
  });
  assert.equal(done.message, "« Sortir les poubelles » est terminée.");
  const { tasks } = await s.space();
  assert.deepEqual(
    tasks.map((task) => task.status),
    ["done"],
  );
});

test("la liste d'épicerie est la note « Épicerie », une ligne par article", async () => {
  const s = await session();
  await s.act({ name: "create_note", title: "Épicerie", body: "Pain" });
  const added = await s.ask(
    "Rajoute du lait, du beurre et des œufs à ma liste d'épicerie",
  );
  assert.equal(added.message, "Ajouté à la note « Épicerie ».");
  const body = async () => (await s.space()).notes[0].body;
  assert.equal(await body(), "Pain\nLait\nBeurre\nŒufs");
  await s.ask("Annule");
  assert.equal(await body(), "Pain");
  assert.equal(s.calls(), 0);
  // Un article inventé par le modèle arrête tout.
  await s.say(
    "Dans ma note Épicerie, rajoute lait et beurre",
    { name: "update_note", reference: "Épicerie", append: "lait" },
    { name: "update_note", reference: "Épicerie", append: "chocolat" },
  );
  assert.equal(s.calls(), 1);
  assert.equal(await body(), "Pain");
});

test("« annule mon souper » demande l'accord, même si le modèle comprend autre chose", async () => {
  const s = await session();
  await s.act({
    name: "create_event",
    title: "Souper chez maman",
    date: "2027-01-22",
    start: "18:00",
    end: "18:30",
  });
  const wrong = { name: "add_expense", label: "souper chez maman", amount: 0 };
  const asked = await s.say("Annule mon souper chez maman", wrong);
  assert.equal(asked.decision, "confirmer");
  assert.match(asked.message, /Souper chez maman/);
  assert.equal((await s.all()).events.length, 1);
  // Un mot de plus, et la règle s'efface.
  const other = await s.say("Annule mon souper chez maman et chez Paul", wrong);
  assert.notEqual(other.decision, "confirmer");
  assert.equal((await s.all()).events.length, 1);
});

test("une mauvaise rubrique proposée pour supprimer est corrigée par le nom", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Devis" });
  const asked = await s.plan("Supprime Devis", {
    decision: "confirmer",
    kind: "note",
    reference: "Devis",
  });
  assert.equal(asked.decision, "confirmer");
  assert.match(asked.message, /la tâche « Devis »/);
});

test("le total d'un commerce ou d'une catégorie ne compte que ses dépenses", async () => {
  const s = await session();
  const spend = (label: string, amount_cents: number, category = "Autre") =>
    s.act({
      name: "add_expense",
      label,
      amount_cents,
      spent_on: "2027-01-12",
      category,
    });
  await spend("Metro", 5230, "Épicerie");
  await spend("Maxi", 2000, "Épicerie");
  await spend("Taxi", 1250);
  const total = async (text: string) =>
    (await s.say(text, { name: "sum_expenses" })).message;
  assert.match(
    await total("Combien j'ai dépensé en épicerie ce mois-ci ?"),
    /Total « Épicerie » pour ce mois-ci : 72,30 \$/,
  );
  assert.match(
    await total("Combien de taxis ce mois-ci, pour les taxis ?"),
    /12,50 \$/,
  );
  assert.equal(
    await total("Combien j'ai dépensé en vêtements ce mois-ci ?"),
    "Aucune dépense « vêtements » pour ce mois-ci.",
  );
  assert.match(
    await total("Combien j'ai dépensé ce mois-ci ?"),
    /Total pour ce mois-ci : 84,80 \$/,
  );
  assert.match(
    await total("Quel est le total de mes dépenses du mois de janvier ?"),
    /84,80 \$/,
  );
});

test("le prochain rendez-vous, puis ceux de la semaine avec leur jour", async () => {
  const s = await session();
  const ask = async (text: string, name: string) =>
    (await s.say(text, { name })).message;
  const next = "C'est quoi mon prochain rendez-vous ?";
  assert.equal(await ask(next, "list_events"), "Aucun rendez-vous à venir.");
  for (const [title, day] of [
    ["Dentiste", "18"],
    ["Comptable", "20"],
  ])
    await s.act({
      name: "create_event",
      title,
      date: "2027-01-" + day,
      start: "10:00",
      end: "11:00",
    });
  assert.equal(
    await ask(next, "list_events"),
    "Ton prochain rendez-vous : « Dentiste » le 18 janvier 2027, de 10 h à 11 h.",
  );
  assert.match(
    await ask("Montre mes prochains rendez-vous", "list_events"),
    /Dentiste.* et « Comptable »/,
  );
  assert.equal(
    await ask("Mes rendez-vous de la semaine prochaine", "list_events"),
    "Rendez-vous pour la semaine prochaine : Dentiste (lundi, 10 h à 11 h) et Comptable (mercredi, 10 h à 11 h).",
  );
});

test("les tâches en retard excluent celles d'aujourd'hui", async () => {
  const s = await session();
  const ask = async (text: string, name: string) =>
    (await s.say(text, { name })).message;
  const late = "Qu'est-ce qui est en retard ?";
  assert.equal(await ask(late, "list_tasks"), "Aucune tâche n'est en retard.");
  await s.act({ name: "create_task", title: "Bail", due_date: "2027-01-14" });
  await s.act({ name: "create_task", title: "Devis", due_date: "2027-01-15" });
  assert.equal(await ask(late, "list_tasks"), "En retard : Bail.");
});

test("le même rendez-vous redemandé n'est pas doublé", async () => {
  const s = await session();
  const again = () =>
    s.say("Mets Dentiste mardi à 10 h", {
      name: "create_event",
      title: "Dentiste",
    });
  await again();
  assert.match((await again()).message, /est déjà à l'agenda/);
  assert.equal((await s.all()).events.length, 1);
});

test("« décale-le » et « corrige-la » touchent le dernier élément du bon genre", async () => {
  const s = await session();
  await s.say("Mets Dentiste mardi à 10 h", {
    name: "create_event",
    title: "Dentiste",
  });
  const start = async () => (await s.all()).events[0].starts_at;
  const later = await s.ask("Décale-le d'une heure plus tard");
  assert.match(later.message, /« Dentiste » est déplacé .* de 11 h à 11 h 30/);
  assert.equal(Date.parse(await start()), Date.parse("2027-01-19T16:00:00Z"));
  assert.match(
    (await s.ask("Avance-le de 30 minutes")).message,
    /10 h 30 à 11 h/,
  );
  assert.match((await s.ask("Mets-le à jeudi")).message, /21 janvier 2027/);
  assert.equal(s.calls(), 1);
  // « La » ne peut pas être ce rendez-vous : la phrase va au modèle.
  await s.plan("Mets-la à vendredi", { decision: "refuser" });
  assert.equal(s.calls(), 2);
  await s.say("J'ai payé 9 $ pour le pain", {
    name: "add_expense",
    label: "pain",
    amount: 9,
  });
  const fixed = await s.ask("Corrige-la à 10 $");
  assert.equal(fixed.message, "« Pain » passe à 10,00 $.");
  assert.equal(s.calls(), 3);
});

test("une question entre-temps n'empêche pas d'annuler la dernière écriture", async () => {
  const s = await session();
  await s.say("J'ai payé 9 $ pour le pain", {
    name: "add_expense",
    label: "pain",
    amount: 9,
  });
  const read = await s.say("Combien j'ai dépensé aujourd'hui ?", {
    name: "sum_expenses",
  });
  assert.equal(read.undo, undefined);
  const undone = await s.ask("Annule");
  assert.equal(
    undone.message,
    "C'est annulé pour « Pain ». Tout est comme avant.",
  );
  assert.equal((await s.all()).expenses.length, 0);
  assert.equal((await s.ask("Annule")).message, "Il n'y a rien à annuler.");
});
