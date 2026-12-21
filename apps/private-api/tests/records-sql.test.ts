import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { localResult, periodSchema, spaceSchema } from "@nova/contracts";
import { migrate } from "../src/fixture.ts";

// Phase 4 : notes, dépenses et rendez-vous, avec les droits réels de l'appelant.
const db = new PGlite();
before(() => migrate(db));
after(() => db.close());

async function actor(demo = false) {
  const sub = randomUUID(),
    session_id = randomUUID();
  await db.query("insert into auth.users(id,is_anonymous) values ($1,$2)", [
    sub,
    demo,
  ]);
  await db.query("insert into auth.sessions(id,user_id) values ($1,$2)", [
    session_id,
    sub,
  ]);
  return { sub, session_id, is_anonymous: demo, role: "authenticated" };
}
type Actor = Awaited<ReturnType<typeof actor>>;
async function invoke(user: Actor, sql: string, parameters: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify(user),
    ]);
    return (await tx.query<{ value: unknown }>(sql, parameters)).rows[0]?.value;
  });
}
const call = async (user: Actor, op: string, payload: object) =>
  localResult.parse(
    await invoke(user, "select public.nova_local($1,$2) as value", [
      op,
      JSON.stringify(payload),
    ]),
  );
const request = () => ({
  request_id: randomUUID(),
  signature: "a".repeat(64),
  manual: true,
});
const run = (user: Actor, ...actions: object[]) =>
  call(user, "apply", { ...request(), actions });
const undo = (user: Actor, ...actions: object[]) =>
  call(user, "apply", { ...request(), undo: true, actions });
const space = async (user: Actor) =>
  spaceSchema.parse(await invoke(user, "select public.nova_space() as value"));
const period = async (user: Actor, from: string, until: string) =>
  periodSchema.parse(
    await invoke(user, "select public.nova_period($1,$2) as value", [
      from,
      until,
    ]),
  );
const event = (title: string, from: string, until: string) => ({
  name: "create_event",
  title,
  starts_at: `2027-01-16T${from}:00.000Z`,
  ends_at: `2027-01-16T${until}:00.000Z`,
});

test("R12 : une note garde ses accents et ses lignes, l'ajout complète la fin", async () => {
  const a = await actor();
  const body = "Pain, bleuets\net sirop d'érable\n\t« été »";
  const made = await run(a, { name: "create_note", title: "Épicerie", body });
  const { id } = made.items![0];
  assert.equal((await space(a)).notes[0].body, body);
  const edit = { name: "update_note", id };
  await run(a, { ...edit, version: 1, append: "Lait" });
  assert.equal((await space(a)).notes[0].body, body + "\nLait");
  await run(a, { ...edit, version: 2, title: "Courses", body: "" });
  await run(a, { ...edit, version: 3, append: "Pommes" });
  const [note] = (await space(a)).notes;
  assert.deepEqual(
    [note.title, note.body, note.version],
    ["Courses", "Pommes", 4],
  );
  const stale = await run(a, { ...edit, version: 1, body: "Écrasé" });
  assert.equal(stale.status, "conflict");
  const long = {
    name: "create_note",
    title: "Longue",
    body: "é".repeat(20000),
  };
  assert.equal((await run(a, long)).status, "completed");
  assert.equal(
    (await run(a, { ...long, body: long.body + "é" })).status,
    "invalid",
  );
});

test("R14 à R16 : cents exacts, correction sur place et total par période", async () => {
  const a = await actor(),
    b = await actor();
  const add = (label: string, amount_cents: number, spent_on: string) => ({
    name: "add_expense",
    label,
    amount_cents,
    spent_on,
  });
  const made = await run(
    a,
    add("Déjeuner", 1250, "2027-01-15"),
    add("Métro", 350, "2027-01-15"),
    add("Café", 405, "2027-01-14"),
  );
  assert.equal(made.items?.length, 3);
  const day = await period(a, "2027-01-15", "2027-01-16");
  assert.equal(day.total_cents, 1600);
  assert.equal(day.expenses[0].category, "Autre");
  const taxi = made.items![0].id;
  const fix = { name: "update_expense", id: taxi, version: 1 };
  await run(a, { ...fix, amount_cents: 1090, category: "Repas" });
  const month = await period(a, "2027-01-01", "2027-02-01");
  assert.equal(month.total_cents, 1090 + 350 + 405);
  assert.equal(month.expenses.length, 3);
  assert.deepEqual(
    month.expenses.find((item) => item.id === taxi),
    {
      id: taxi,
      label: "Déjeuner",
      amount_cents: 1090,
      spent_on: "2027-01-15",
      category: "Repas",
      version: 2,
    },
  );
  assert.equal((await period(b, "2027-01-01", "2027-02-01")).total_cents, 0);
  for (const amount_cents of [0, -5, 12.5, "1250", null, 1e10])
    assert.equal(
      (await run(a, { ...add("Refus", 1, "2027-01-15"), amount_cents })).status,
      "invalid",
    );
  const dollars = { ...add("Refus", 1, "2027-01-15"), currency: "USD" };
  assert.equal((await run(a, dollars)).status, "invalid");
});

test("R17 et R18 : créneaux contigus permis, chevauchement refusé même en parallèle", async () => {
  const a = await actor(),
    b = await actor();
  const first = await run(a, event("Dîner", "17:00", "18:00"));
  await run(a, event("Marche", "18:00", "18:30"));
  const clash = await run(a, event("Appel", "17:30", "18:15"));
  assert.equal(clash.status, "overlap");
  assert.equal(
    (await run(b, event("Appel", "17:30", "18:15"))).status,
    "completed",
  );
  // Deux rendez-vous du même lot se gênent aussi, et le lot entier est retiré.
  const lot = await run(
    a,
    { name: "create_task", title: "Réserver" },
    event("Répétition", "20:00", "21:00"),
    event("Enregistrement", "20:30", "22:00"),
  );
  assert.equal(lot.status, "overlap");
  assert.equal((await space(a)).tasks.length, 0);
  const move = {
    name: "update_event",
    id: first.items![0].id,
    version: 1,
    starts_at: "2027-04-09T19:00:00.000Z",
    ends_at: "2027-04-09T20:00:00.000Z",
  };
  assert.equal((await run(a, move)).status, "completed");
  const april = await period(a, "2027-04-09", "2027-04-10");
  assert.deepEqual(
    april.events.map((item) => [item.title, item.version]),
    [["Dîner", 2]],
  );
  const back = {
    ...move,
    version: 2,
    starts_at: event("", "17:45", "").starts_at,
  };
  assert.equal(
    (await run(a, { ...back, ends_at: event("", "", "18:45").ends_at })).status,
    "overlap",
  );
  const several = await Promise.all(
    ["Un", "Deux", "Trois"].map((title) =>
      run(a, event(title, "12:00", "13:00")),
    ),
  );
  assert.deepEqual(several.map(({ status }) => status).sort(), [
    "completed",
    "overlap",
    "overlap",
  ]);
  // Le déclencheur protège aussi une écriture directe de la table.
  await assert.rejects(
    invoke(
      a,
      "insert into events(title,starts_at,ends_at) values ('Direct','2027-01-16T12:30Z','2027-01-16T12:45Z')",
    ),
    { code: "N0002" },
  );
  for (const action of [
    { ...event("Vide", "12:00", "12:00") },
    { ...event("Inversé", "15:00", "14:00") },
    { name: "create_event", title: "Sans fin", starts_at: move.starts_at },
    { ...event("Local", "15:00", "16:00"), starts_at: "2027-01-16T15:00" },
  ])
    assert.equal((await run(a, action)).status, "invalid");
});

test("la période suit les jours de Toronto, même à 23 ou 25 heures", async () => {
  const a = await actor();
  const at = (title: string, starts_at: string, ends_at: string) => ({
    name: "create_event",
    title,
    starts_at,
    ends_at,
  });
  await run(
    a,
    at("Veille", "2027-03-14T04:30:00.000Z", "2027-03-14T04:45:00.000Z"),
    at("Printemps", "2027-03-14T05:00:00.000Z", "2027-03-14T06:00:00.000Z"),
    at("Soir", "2027-03-15T03:30:00.000Z", "2027-03-15T03:45:00.000Z"),
  );
  const day = await period(a, "2027-03-14", "2027-03-15");
  assert.deepEqual(
    day.events.map((item) => item.title),
    ["Printemps", "Soir"],
  );
  const wrong = [
    ["2027-01-02", "2027-01-01"],
    ["2020-01-01", "2027-01-01"],
  ];
  for (const span of wrong)
    assert.equal(
      await invoke(a, "select public.nova_period($1,$2) as value", span),
      null,
    );
});

test("suppression confirmée des notes, dépenses et rendez-vous, version comprise", async () => {
  const a = await actor(),
    b = await actor();
  const made = await run(
    a,
    { name: "create_note", title: "Brouillon" },
    { name: "add_expense", label: "Taxi", amount_cents: 890 },
    event("Atelier", "14:00", "15:00"),
  );
  for (const { kind, id } of made.items!) {
    const remove = { name: "delete_" + kind, id, version: 1 };
    assert.equal((await run(a, remove)).status, "invalid");
    const prepare = (user: Actor, confirmation_id: string, more = {}) =>
      call(user, "prepare_delete", {
        ...request(),
        kind,
        id,
        version: 1,
        confirmation_id,
        ...more,
      });
    assert.equal((await prepare(b, randomUUID())).status, "conflict");
    assert.equal(
      (await prepare(a, randomUUID(), { kind: "profile" })).status,
      "invalid",
    );
    const req = { ...request(), confirmation_id: randomUUID() };
    await prepare(a, req.confirmation_id, req);
    // Le jeton d'une nature ne vaut pas pour une autre.
    const other = kind === "note" ? "delete_expense" : "delete_note";
    assert.equal(
      (
        await call(a, "apply", {
          ...req,
          actions: [{ ...remove, name: other }],
        })
      ).status,
      "conflict",
    );
    const next = { ...request(), confirmation_id: randomUUID() };
    await prepare(a, next.confirmation_id, next);
    assert.equal(
      (await call(a, "apply", { ...next, actions: [remove] })).status,
      "completed",
    );
  }
  const left = await space(a);
  assert.deepEqual([left.notes, left.expenses], [[], []]);
});

test("l'annulation ne retire que ce qui vient d'être créé, jamais un élément modifié", async () => {
  const a = await actor(),
    b = await actor();
  const made = await run(
    a,
    { name: "create_task", title: "À retirer" },
    { name: "create_note", title: "À garder" },
    { name: "add_expense", label: "Ancienne", amount_cents: 100 },
  );
  const [task, note, expense] = made.items!.map(({ kind, id }) => ({
    name: "delete_" + kind,
    id,
    version: 1,
  }));
  assert.equal((await undo(b, task)).status, "conflict");
  const reserved = { ...request(), manual: false, undo: true, actions: [task] };
  assert.equal((await call(a, "apply", reserved)).status, "invalid");
  await run(a, { name: "update_note", id: note.id, version: 1, body: "Suite" });
  // Une seule ligne périmée suffit à garder tout le lot.
  assert.equal((await undo(a, task, note)).status, "conflict");
  assert.equal((await space(a)).tasks.length, 1);
  await db.query(
    "update public.expenses set created_at = now() - interval '11 minutes' where id = $1",
    [expense.id],
  );
  assert.equal((await undo(a, { ...expense, version: 2 })).status, "conflict");
  assert.equal((await undo(a, task)).status, "completed");
  const theme = { name: "set_theme", theme: "system" };
  assert.equal((await run(a, theme)).status, "invalid");
  assert.equal((await undo(a, theme)).status, "completed");
  const left = await space(a);
  assert.deepEqual(
    [left.tasks.length, left.notes.length, left.expenses.length],
    [0, 1, 1],
  );
});

test("la démo, une autre personne et une session fermée n'écrivent rien", async () => {
  const a = await actor(),
    b = await actor(),
    demo = await actor(true);
  const note = { name: "create_note", title: "Privée" };
  const { items } = await run(a, note);
  assert.equal((await run(demo, note)).status, "unauthorized");
  const steal = { name: "update_note", id: items![0].id, version: 1 };
  assert.equal((await run(b, { ...steal, body: "Volé" })).status, "conflict");
  const before = (await space(a)).notes;
  assert.equal(before.length, 1);
  await assert.rejects(
    invoke(a, "select nova_private.apply_actions($1,'[]','undo')", [a.sub]),
    { code: "42501" },
  );
  await db.query("delete from auth.sessions where id=$1", [a.session_id]);
  assert.equal((await run(a, note)).status, "unauthorized");
  assert.equal(
    await invoke(
      a,
      "select public.nova_period('2027-01-01','2027-02-01') as value",
    ),
    null,
  );
});
