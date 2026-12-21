import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { localResult, spaceSchema } from "@nova/contracts";
import { migrate } from "../src/fixture.ts";

// Les appels de la RPC utilisent toujours les droits PostgreSQL de l'appelant.
// Seuls les montages (comptes, passage du temps, panne) sont faits par le banc.
const db = new PGlite();
before(() => migrate(db));
after(() => db.close());

async function actor(demo = false, sub = randomUUID()) {
  const session_id = randomUUID();
  await db.query(
    "insert into auth.users(id,is_anonymous) values ($1,$2) on conflict do nothing",
    [sub, demo],
  );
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
const request = () => ({ request_id: randomUUID(), signature: "a".repeat(64) });
const call = async (user: Actor, op: string, payload: object) =>
  localResult.parse(
    await invoke(user, "select public.nova_local($1,$2) as value", [
      op,
      JSON.stringify(payload),
    ]),
  );
const space = async (user: Actor) =>
  spaceSchema.parse(await invoke(user, "select public.nova_space() as value"));
const manual = (user: Actor, action: object) =>
  call(user, "apply", { ...request(), manual: true, actions: [action] });
const create = { name: "create_task", title: "Relire le devis" };
const note = {
  name: "create_note",
  title: "Essais",
  body: "Vérifier le micro\nà Québec",
};
const navigation = { name: "navigate", target: "tasks" };

async function ask(user: Actor, actions: object[]) {
  const req = request();
  assert.equal((await call(user, "reserve", req)).status, "reserved");
  return call(user, "apply", { ...req, manual: false, actions });
}

test("R07 : journée de Toronto, ordre des rendez-vous, total en cents et isolation", async () => {
  const a = await actor(),
    b = await actor();
  const date = (await space(a)).day.date;
  await invoke(
    a,
    `insert into expenses(label,amount_cents,spent_on) values
    ('Hier',100,$1::date-1),('Taxi',1250,$1::date),('Demain',200,$1::date+1)`,
    [date],
  );
  await invoke(
    a,
    "insert into expenses(label,amount_cents,spent_on) values ('Repas',750,$1)",
    [date],
  );
  await invoke(
    a,
    `insert into events(title,starts_at,ends_at)
    select name, at_time, at_time + interval '1 minute' from (
      select name, ($1::date + delta) at time zone 'America/Toronto' as at_time
      from (values ('Demain',interval '1 day'),('Soir',interval '23:59'),
                   ('Hier',interval '-1 minute'),('Matin',interval '0')) t(name,delta)
    ) today`,
    [date],
  );
  const data = await space(a);
  assert.deepEqual(data.day, { date, total_cents: 2000 });
  assert.deepEqual(
    data.expenses.map((x) => x.label),
    ["Taxi", "Repas"],
  );
  assert.deepEqual(
    data.events.map((x) => x.title),
    ["Matin", "Soir"],
  );
  const other = await space(b);
  assert.deepEqual(other.day, { date, total_cents: 0 });
  assert.deepEqual([other.events, other.expenses], [[], []]);
});

test("R08 : navigation limitée aux rubriques connues et thème persistant", async () => {
  const a = await actor();
  const result = await ask(a, [
    { name: "set_theme", theme: "dark" },
    { name: "navigate", target: "today" },
  ]);
  assert.equal(result.target, "today");
  assert.equal((await space(a)).profile.theme, "dark");
  assert.equal((await ask(a, [{ name: "list_tasks" }])).target, "tasks");
  assert.equal((await ask(a, [{ name: "get_day" }])).target, "today");
  const bad = await ask(a, [
    { name: "set_theme", theme: "light" },
    { name: "navigate", target: "https://example.test" },
  ]);
  assert.equal(bad.status, "invalid");
  assert.equal((await space(a)).profile.theme, "dark");
});

test("R09, R19, R20 : version, date, priorité et statut sur le seul identifiant résolu", async () => {
  const a = await actor();
  const first = await manual(a, { ...create, due_date: "2027-04-08" });
  const second = await ask(a, [{ ...create, due_date: "2027-04-09" }]);
  const edit = {
    name: "update_task",
    id: second.task_id,
    version: 1,
    priority: "high",
    status: "done",
  };
  assert.equal((await ask(a, [edit])).task_id, second.task_id);
  assert.equal(
    (await manual(a, { ...edit, title: "Écrasement" })).status,
    "conflict",
  );
  const tasks = (await space(a)).tasks;
  assert.equal(tasks.length, 2);
  assert.deepEqual(
    tasks.find((t) => t.id === first.task_id),
    {
      id: first.task_id,
      title: create.title,
      due_date: "2027-04-08",
      priority: "normal",
      status: "pending",
      version: 1,
    },
  );
  assert.deepEqual(
    tasks.find((t) => t.id === second.task_id),
    {
      id: second.task_id,
      title: create.title,
      due_date: "2027-04-09",
      priority: "high",
      status: "done",
      version: 2,
    },
  );
  assert.equal(
    (await manual(a, { ...edit, version: 2, due_date: null, title: "Relu" }))
      .status,
    "completed",
  );
  assert.equal(
    (await space(a)).tasks.find((t) => t.id === second.task_id)?.due_date,
    null,
  );
});

test("R05 à R06 : aucune écriture pour la démo, un autre propriétaire ou une session révoquée", async () => {
  const a = await actor(),
    b = await actor(),
    demo = await actor(true);
  const { task_id: id } = await manual(a, create);
  assert.equal((await manual(demo, create)).status, "unauthorized");
  assert.equal((await call(demo, "reserve", request())).status, "unauthorized");
  assert.equal(
    (await manual(b, { name: "update_task", id, version: 1, status: "done" }))
      .status,
    "conflict",
  );
  assert.equal(
    (
      await call(b, "prepare_delete", {
        ...request(),
        id,
        version: 1,
        manual: true,
        confirmation_id: randomUUID(),
      })
    ).status,
    "conflict",
  );
  await assert.rejects(invoke(a, "delete from public.tasks"), {
    code: "42501",
  });
  await assert.rejects(
    invoke(a, "select * from nova_private.apply_actions($1,'[]','confirmed')", [
      a.sub,
    ]),
    { code: "42501" },
  );
  await assert.rejects(
    invoke(a, "select confirmation_hash from public.commands"),
    { code: "42501" },
  );
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      await tx.query("select nova_local('status','{}')");
    }),
    { code: "42501" },
  );
  assert.equal((await space(a)).tasks[0].version, 1);
  assert.equal((await space(b)).tasks.length, 0);
  const req = request();
  await call(a, "reserve", req);
  await db.query("delete from auth.sessions where id=$1", [a.session_id]);
  assert.equal(
    (await call(a, "apply", { ...req, manual: false, actions: [create] }))
      .status,
    "unauthorized",
  );
});

test("R10 à R11 : suppression unitaire liée à la session, l'identifiant, la version et 60 secondes", async () => {
  const a = await actor(),
    other = await actor(false, a.sub);
  const { task_id: id } = await manual(a, create);
  const second = await manual(a, { ...create, title: "Signer le devis" });
  const remove = { name: "delete_task", id, version: 1 };
  async function prepare(manual = false) {
    const req = request(),
      confirmation_id = randomUUID();
    if (!manual) await call(a, "reserve", req);
    const result = await call(a, "prepare_delete", {
      ...req,
      manual,
      id,
      version: 1,
      confirmation_id,
    });
    assert.equal(result.status, "reserved");
    assert.equal(result.task_id, id);
    return { ...req, manual, confirmation_id, actions: [remove] };
  }
  assert.equal((await manual(a, remove)).status, "invalid");
  const aborted = await prepare();
  assert.equal(
    (
      await call(a, "cancel", {
        request_id: aborted.request_id,
        signature: aborted.signature,
      })
    ).status,
    "cancelled",
  );
  assert.equal((await call(a, "apply", aborted)).status, "cancelled");

  const expired = await prepare();
  await db.query(
    "update public.commands set confirm_until=now() where request_id=$1",
    [expired.request_id],
  );
  assert.equal((await call(a, "apply", expired)).status, "cancelled");
  const wrongToken = await prepare(true);
  assert.equal(
    (await call(a, "apply", { ...wrongToken, confirmation_id: randomUUID() }))
      .status,
    "conflict",
  );
  const wrongTarget = await prepare(true);
  assert.equal(
    (
      await call(a, "apply", {
        ...wrongTarget,
        actions: [{ ...remove, id: second.task_id }],
      })
    ).status,
    "conflict",
  );
  const mass = await prepare(true);
  assert.equal(
    (
      await call(a, "apply", {
        ...mass,
        actions: [remove, { ...remove, id: second.task_id }],
      })
    ).status,
    "conflict",
  );
  const confirmed = await prepare();
  assert.equal((await call(other, "apply", confirmed)).status, "conflict");
  assert.equal((await space(a)).tasks.length, 2);
  assert.equal((await call(a, "apply", confirmed)).status, "completed");
  assert.equal((await call(a, "apply", confirmed)).replayed, true);
  const stale = {
    ...request(),
    id: second.task_id,
    version: 1,
    manual: true,
    confirmation_id: randomUUID(),
  };
  assert.equal((await call(a, "prepare_delete", stale)).status, "reserved");
  await manual(a, {
    name: "update_task",
    id: second.task_id,
    version: 1,
    priority: "high",
  });
  const { id: target, version, ...pending } = stale;
  assert.equal(
    (
      await call(a, "apply", {
        ...pending,
        actions: [{ name: "delete_task", id: target, version }],
      })
    ).status,
    "conflict",
  );
  assert.deepEqual(
    (await space(a)).tasks.map((t) => t.id),
    [target],
  );
});

test("R21 à R23 : refus de quatre actions et panne réelle à la deuxième écriture", async () => {
  const a = await actor();
  const actions = [create, note, navigation];
  assert.equal((await ask(a, [...actions, create])).status, "invalid");
  await db.exec(
    "alter table public.notes add constraint panne check (false) not valid",
  );
  try {
    const failed = await ask(a, actions);
    assert.equal(failed.status, "invalid");
    assert.equal(failed.target, undefined);
    assert.equal(failed.task_id, undefined);
    const snapshot = await space(a);
    assert.deepEqual([snapshot.tasks, snapshot.notes], [[], []]);
  } finally {
    await db.exec("alter table public.notes drop constraint panne");
  }
  const ok = await ask(a, actions);
  assert.equal(ok.target, "tasks");
  const snapshot = await space(a);
  assert.deepEqual(
    snapshot.tasks.map((t) => t.id),
    [ok.task_id],
  );
  assert.deepEqual(
    snapshot.notes.map((n) => n.body),
    [note.body],
  );
});

test("R31 : réservation unique, réponse perdue, deux reprises et aucun texte dans le registre", async () => {
  const a = await actor(),
    b = await actor(),
    req = request();
  const status = { request_id: req.request_id };
  const payload = {
    ...req,
    manual: false,
    actions: [create, note, navigation],
  };
  assert.equal((await call(a, "apply", payload)).status, "conflict");
  assert.equal((await call(a, "reserve", req)).status, "reserved");
  assert.equal((await call(a, "reserve", req)).status, "pending");
  assert.equal(
    (await call(a, "reserve", { ...req, signature: "b".repeat(64) })).status,
    "conflict",
  );
  assert.equal(
    (await call(a, "apply", { ...payload, manual: true })).status,
    "conflict",
  );
  const result = await call(a, "apply", payload);
  assert.equal(result.status, "completed");
  assert.equal(result.replayed, false);
  // La reprise ne redonne pas les identifiants : rien ne peut être annulé deux fois.
  const { items, ...again } = { ...result, replayed: true };
  assert.deepEqual(
    items?.map((item) => item.kind),
    ["task", "note"],
  );
  assert.deepEqual(await call(a, "apply", payload), again);
  assert.deepEqual(await call(a, "reserve", req), again);
  assert.deepEqual(await call(a, "status", status), {
    status: "completed",
    task_id: result.task_id,
    target: "tasks",
  });
  assert.equal(
    (await call(a, "apply", { ...payload, actions: [navigation] })).status,
    "conflict",
  );
  assert.equal((await call(b, "status", status)).status, "not_found");
  assert.equal((await call(b, "reserve", req)).status, "reserved");
  assert.equal((await call(b, "finish", req)).status, "completed");
  assert.equal((await call(b, "apply", payload)).status, "conflict");
  const snapshot = await space(a);
  assert.deepEqual([snapshot.tasks.length, snapshot.notes.length], [1, 1]);
  const data = await db.query(
    "select * from public.commands where owner_id=$1",
    [a.sub],
  );
  assert.equal(data.rows.length, 1);
  assert.doesNotMatch(
    JSON.stringify(data.rows),
    /Relire le devis|Vérifier le micro|Essais/,
  );
});

test("R33 : cinq réservations IA par minute et session, y compris les refus et les pannes", async () => {
  const a = await actor(),
    other = await actor(false, a.sub),
    first = request();
  assert.equal((await call(a, "reserve", first)).status, "reserved");
  assert.equal((await call(a, "cancel", first)).status, "cancelled");
  for (let n = 0; n < 4; n++) {
    const req = request();
    assert.equal((await call(a, "reserve", req)).status, "reserved");
    assert.equal((await call(a, "finish", req)).status, "completed");
  }
  assert.equal((await call(a, "reserve", request())).status, "rate_limited");
  assert.equal((await call(a, "reserve", first)).status, "cancelled");
  assert.equal((await manual(a, create)).status, "completed");
  assert.equal((await call(other, "reserve", request())).status, "reserved");
  await db.query(
    "update public.commands set created_at=now()-interval '1 minute' where request_id=$1",
    [first.request_id],
  );
  assert.equal((await call(a, "reserve", request())).status, "reserved");
  assert.equal((await call(a, "reserve", request())).status, "rate_limited");
});

test("Validation SQL indépendante des champs, types, dates et identifiants", async () => {
  const a = await actor();
  for (const req of [
    { ...request(), owner_id: randomUUID() },
    { ...request(), signature: "texte libre" },
    { ...request(), request_id: "invalide" },
  ])
    assert.equal((await call(a, "reserve", req)).status, "invalid");
  for (const action of [
    {},
    { ...create, owner_id: randomUUID() },
    { ...create, title: null },
    { ...create, title: "\t" },
    { ...create, priority: "urgent" },
    { ...create, due_date: "2027-02-30" },
    { ...create, due_date: "tomorrow" },
    { ...create, priority: null },
    { name: "set_theme", theme: "system" },
    { name: "update_task", id: randomUUID(), version: "1", status: "done" },
  ])
    assert.equal((await manual(a, action)).status, "invalid");
  assert.deepEqual((await space(a)).tasks, []);
});
