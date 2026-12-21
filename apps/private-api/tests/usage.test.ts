import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { everyday } from "../src/dialogue.ts";
import { connect, openBench, type Bench } from "./session.ts";

// Des tournures entendues au Québec, avec les réponses que le modèle donne vraiment,
// souvent dans la mauvaise rubrique. Dimanche 20 décembre 2026, 15 h à Toronto.
const start = "2026-12-20T20:00:00Z";
let bench: Bench;
before(async () => {
  bench = await openBench();
});
after(() => bench.close());
beforeEach(async () => {
  for (const table of ["tasks", "notes", "expenses", "events", "commands"])
    await bench.db.exec("delete from public." + table);
});

async function session() {
  const state = { now: new Date(start), answer: undefined as unknown };
  let calls = 0;
  let pause: (() => Promise<void>) | undefined;
  const opened = await connect(
    bench,
    async () => {
      calls++;
      await pause?.();
      return state.answer;
    },
    "b",
    () => state.now,
  );
  return {
    ...opened,
    state,
    calls: () => calls,
    hold: (wait?: () => Promise<void>) => void (pause = wait),
    say: (text: string, ...actions: object[]) => {
      state.answer = { decision: "executer", actions };
      return opened.ask(text);
    },
    plan: (text: string, decision = "refuser") => {
      state.answer = { decision };
      return opened.ask(text);
    },
    all: () => opened.period("2026-01-01", "2027-12-31"),
  };
}
const status = (code: number) => (error: unknown) =>
  (error as { status?: number }).status === code;
const task = (title: string, rest: object = {}) => ({
  name: "create_task",
  title,
  ...rest,
});
const slot = (title: string, date: string, from: string, to: string) => ({
  name: "create_event",
  title,
  date,
  start: from,
  end: to,
});

test("le nom dit retrouve la ligne, même si le modèle se trompe de rubrique", async () => {
  const s = await session();
  await s.act(task("Appeler le garage", { due_date: "2026-12-21" }));
  const moved = await s.say("reporte l'appel au garage à vendredi", {
    name: "update_expense",
    reference: "appel au garage",
  });
  assert.equal(
    moved.message,
    "« Appeler le garage » est prévue pour le 25 décembre 2026.",
  );
  const asked = await s.plan("Enlève le garage de mes tâches");
  assert.equal(asked.decision, "confirmer");
  assert.equal((await s.space()).tasks.length, 1);
});

test("« mets le party mardi à 17 h » crée le rendez-vous, sauf s'il existe", async () => {
  const s = await session();
  const plan = (reference: string) => ({ name: "move_event", reference });
  await s.say("Mets le party de bureau mardi à 17 h", plan("party de bureau"));
  await s.say("Mets le party de bureau mardi à 18 h", plan("party de bureau"));
  const none = await s.say("Déplace le yoga mardi à 10 h", plan("yoga"));
  assert.equal(
    none.message,
    "Je ne trouve pas ce rendez-vous. Aucune modification.",
  );
  const { events } = await s.all();
  assert.deepEqual(
    events.map(({ title, starts_at }) => [title, Date.parse(starts_at)]),
    [["Party de bureau", Date.parse("2026-12-22T23:00:00Z")]],
  );
});

test("une chose dite faite termine sa tâche, et rien d'autre", async () => {
  const s = await session();
  await s.act(task("Appeler le plombier"));
  const done = await s.plan("Le plombier est appelé");
  assert.equal(done.message, "« Appeler le plombier » est terminée.");
  const lost = await s.say("J'ai fini les courses", {
    name: "navigate",
    target: "expenses",
  });
  assert.equal(
    lost.message,
    "Je ne trouve pas cette tâche. Aucune modification.",
  );
});

test("une dépense simple se lit même quand le modèle refuse", async () => {
  const s = await session();
  await s.plan("J'ai payé 60 $ d'essence et de lave-auto");
  await s.say("J'ai dépensé 30 $ au IGA et au Jean Coutu hier", {
    name: "sum_expenses",
  });
  for (const text of [
    "J'ai payé 45 $ d'épicerie avec un billet de 50",
    "J'ai payé 80 $ de linge et 15 $ de dîner",
    "J'ai séparé une facture de 80 $ en deux avec Luc",
  ]) {
    const { message } = await s.plan(text);
    assert.match(message, /^Dis-moi la dépense et son montant/);
  }
  const { expenses } = await s.all();
  assert.deepEqual(
    expenses
      .map(({ label, amount_cents, spent_on }) => [
        label,
        amount_cents,
        spent_on,
      ])
      .sort(),
    [
      ["Essence et lave-auto", 6000, "2026-12-20"],
      ["IGA et Jean Coutu", 3000, "2026-12-19"],
    ],
  );
});

test("libre ou non : la réponse nomme ce qui occupe ce moment", async () => {
  const s = await session();
  await s.act(slot("Souper chez maman", "2026-12-24", "18:00", "21:00"));
  const ask = async (text: string) => (await s.plan(text)).message;
  assert.equal(
    await ask("Chus-tu libre jeudi soir ?"),
    "Non : « Souper chez maman » le 24 décembre 2026, de 18 h à 21 h.",
  );
  assert.equal(
    await ask("Suis-je libre jeudi matin ?"),
    "Oui, rien à l'agenda le 24 décembre 2026 en avant-midi.",
  );
  assert.match(await ask("Es-tu libre jeudi ?"), /^Pas toute la journée : /);
  assert.equal(
    await ask("Suis-je libre demain ?"),
    "Oui, rien à l'agenda demain.",
  );
});

test("« c'est quand ? » et « qu'est-ce qui presse ? » se répondent sans rien écrire", async () => {
  const s = await session();
  await s.act(slot("Dentiste", "2026-12-22", "14:00", "15:00"));
  await s.act(task("Payer Vidéotron", { due_date: "2026-12-18" }));
  await s.act(task("Commander des beignes", { priority: "high" }));
  const ask = async (text: string) => (await s.plan(text)).message;
  assert.equal(
    await ask("J'ai-tu un rendez-vous chez le dentiste en janvier ?"),
    "Rien de ce nom pour janvier 2027. « Dentiste » le 22 décembre 2026, de 14 h à 15 h.",
  );
  assert.equal(
    await ask("C'est quoi qui presse le plus ?"),
    "En retard : Payer Vidéotron. En priorité élevée : Commander des beignes.",
  );
});

test("une date dite plus loin ne change pas la ligne visée, et « quand » n'est pas toujours une question", async () => {
  const s = await session();
  await s.act(slot("Rencontre", "2026-12-20", "16:00", "16:30"));
  const moved = await s.say(
    "Déplace Rencontre à demain à 11 h et donne-moi les rendez-vous de demain.",
    { name: "move_event", reference: "Rencontre", date: "2026-12-21" },
    { name: "list_events" },
  );
  assert.equal(moved.decision, "executer");
  const { events } = await s.all();
  assert.equal(events[0].starts_at, "2026-12-21T16:00:00+00:00");
  const still = await s.say(
    "Déplace ma rencontre de mercredi à jeudi à 11 h et ouvre l'agenda",
    { name: "move_event", reference: "rencontre", date: "2026-12-24" },
    { name: "navigate", target: "events" },
  );
  assert.equal(still.message, "Parles-tu de « Rencontre » ?");
  for (const text of [
    "Continue de m'écouter quand mon téléphone est verrouillé.",
    "Peux-tu m'écouter quand mon téléphone est verrouillé ?",
  ])
    assert.equal((await s.plan(text)).decision, "refuser", text);
  assert.match(
    (await s.plan("Je vois Rencontre quand ?")).message,
    /21 décembre|demain/,
  );
});

test("une date inventée par le modèle est ignorée, une date incomprise fait demander", async () => {
  const s = await session();
  await s.say("Rappelle-moi à 21 h de prendre mes pilules", {
    ...task("Prendre les pilules"),
    due_date: "2026-01-01",
  });
  const [event] = (await s.all()).events;
  assert.equal(event.title, "Prendre mes pilules");
  assert.equal(Date.parse(event.starts_at), Date.parse("2026-12-21T02:00Z"));
  const asked = await s.say("Ajoute la tâche payer Bell à la fin du mois", {
    ...task("payer Bell"),
    due_date: "2026-12-31",
  });
  assert.equal(asked.decision, "preciser");
  assert.equal((await s.space()).tasks.length, 0);
});

test("l'heure dite avant l'action et un total refusé par le modèle", async () => {
  const s = await session();
  assert.equal(
    everyday("Rappelle-moi à 21 h de prendre mes pilules."),
    "Rappelle-moi de prendre mes pilules à 21 h",
  );
  await s.act({
    name: "add_expense",
    label: "Maxi",
    amount_cents: 4025,
    spent_on: "2026-12-15",
    category: "Autre",
  });
  const total = await s.plan("combien j'ai mis chez Maxi");
  assert.equal(total.message, "Total « Maxi » pour ce mois-ci : 40,25 $.");
});

test("« oui » accepte la seule ligne proposée", async () => {
  const s = await session();
  await s.act({
    name: "create_note",
    title: "Mesures du salon",
    body: "12 pieds",
  });
  const asked = await s.say("Ajoute à la note du salon le plafond est haut", {
    name: "update_note",
    reference: "salon",
    append: "le plafond est haut",
  });
  assert.equal(asked.message, "Parles-tu de « Mesures du salon » ?");
  const before = s.calls();
  assert.equal((await s.plan("oui")).decision, "executer");
  assert.equal(s.calls(), before);
  assert.equal(
    (await s.space()).notes[0].body,
    "12 pieds\nle plafond est haut",
  );
});

test("le contexte s'oublie après cinq minutes", async (t) => {
  const s = await session();
  await s.say("Ajoute la tâche payer Hydro", task("payer Hydro"));
  const real = Date.now;
  t.mock.method(Date, "now", () => real() + 6 * 60_000);
  const late = await s.say("Reporte-la à mercredi", {
    name: "update_task",
    reference: "@last",
    due_date: "2026-12-23",
  });
  assert.equal(late.decision, "preciser");
  assert.equal((await s.space()).tasks[0].due_date, null);
});

test("deux demandes en même temps : la deuxième attend son tour", async () => {
  const s = await session();
  let open = () => {};
  s.hold(() => new Promise<void>((resolve) => (open = resolve)));
  const first = s.say("Ajoute la tâche payer Hydro", task("payer Hydro"));
  await assert.rejects(s.ask("Ajoute la tâche payer Bell"), status(409));
  while (!s.calls()) await new Promise((next) => setTimeout(next, 5));
  open();
  assert.equal((await first).decision, "executer");
  assert.equal((await s.space()).tasks.length, 1);
});

test("une ligne se relit par son identifiant, jamais celle d'une autre personne", async () => {
  const s = await session();
  await s.act(task("Payer Hydro"));
  await s.act({
    name: "add_expense",
    label: "Taxi",
    amount_cents: 1250,
    spent_on: "2026-12-20",
    category: "Autre",
  });
  const [{ id }] = (await s.space()).tasks;
  const [expense] = (await s.all()).expenses;
  const other = await connect(bench, async () => ({}), "a");
  const read = (from: typeof other, path: string) =>
    from.service.handle(from.token, "", "items/" + path);
  assert.deepEqual(await read(s, "expense/" + expense.id), {
    kind: "expense",
    ...expense,
  });
  assert.equal(
    ((await read(s, "task/" + id)) as { title: string }).title,
    "Payer Hydro",
  );
  await assert.rejects(read(other, "task/" + id), status(404));
  await assert.rejects(read(s, "note/" + id), status(404));
  for (const path of ["task/1", "profile/" + id])
    await assert.rejects(read(s, path), status(400));
});

test("les textes et les dates impossibles sont refusés avant la base", async () => {
  const s = await session();
  for (const action of [
    task("Coupé \ud800"),
    task("Nul \0"),
    task("Loin", { due_date: "0226-01-01" }),
    task("Jamais", { due_date: "2026-02-30" }),
    slot("Plus tard", "2101-01-01", "10:00", "11:00"),
  ])
    await assert.rejects(s.act(action), status(400));
  await assert.rejects(s.period("2026-02-30", "2026-03-05"), status(400));
  assert.equal((await s.space()).tasks.length, 0);
});
