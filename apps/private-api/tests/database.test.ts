import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

// Une base PostgreSQL éphémère par suite. Aucune connexion à une base du développeur.
const db = new PGlite();
const root = new URL("../../../supabase/", import.meta.url);
before(async () => {
  const run = async (file: string) =>
    db.exec(await readFile(new URL(file, root), "utf8"));
  await run("local/bootstrap.sql");
  const files = await readdir(new URL("migrations/", root));
  for (const file of files.filter((f) => f.endsWith(".sql")).sort())
    await run("migrations/" + file);
});
after(async () => {
  await db.close();
});

async function actor(demo = false) {
  const sub = randomUUID();
  const session_id = randomUUID();
  await db.query("insert into auth.users(id,is_anonymous) values($1,$2)", [
    sub,
    demo,
  ]);
  await db.query("insert into auth.sessions(id,user_id) values($1,$2)", [
    session_id,
    sub,
  ]);
  return { sub, session_id, is_anonymous: demo, role: "authenticated" };
}

type Claims = Awaited<ReturnType<typeof actor>>;
async function asUser<T = Record<string, unknown>>(
  claims: Claims,
  sql: string,
  params: unknown[] = [],
) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify(claims),
    ]);
    return (await tx.query<T>(sql, params)).rows;
  });
}

type Space = {
  profile: {
    user_id: string;
    is_demo: boolean;
    locale: string;
    currency: string;
    theme: string;
  };
  tasks: {
    id: string;
    owner_id: string;
    title: string;
    version: number;
    priority: string;
  }[];
  notes: { id: string; owner_id: string; title: string; body: string }[];
};
async function space(claims: Claims) {
  return (
    await asUser<{ value: Space | null }>(
      claims,
      "select public.nova_space() as value",
    )
  )[0].value;
}
async function preview(
  claims: Claims,
  id: string,
  signature = "a".repeat(64),
  target = "notes",
) {
  const rows = await asUser<{ value: { status: string; replayed?: boolean } }>(
    claims,
    "select public.nova_preview($1,$2,$3) as value",
    [id, signature, target],
  );
  return rows[0].value;
}

test("R04 : création du profil par Auth et contrôle des droits sans connexion", async () => {
  const a = await actor();
  const { profile, tasks, notes } = (await space(a))!;
  assert.equal(profile.user_id, a.sub);
  assert.equal(profile.is_demo, false);
  assert.equal(profile.locale, "fr-CA");
  assert.equal(profile.currency, "CAD");
  assert.deepEqual([tasks, notes], [[], []]);
  await asUser(a, "update profiles set theme='dark'");
  assert.equal((await space(a))?.profile.theme, "dark");
  for (const query of [
    "select nova_space()",
    "select * from tasks",
    "select * from notes",
  ]) {
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.exec("set local role anon");
        await tx.query(query);
      }),
      { code: "42501" },
    );
  }
  assert.equal(await space({ ...a, session_id: randomUUID() }), null);
  assert.equal(await space({ ...a, is_anonymous: true }), null);
});

test("R05 : isolation des quatre tables métier, versions et contrôle des propriétaires", async () => {
  const a = await actor();
  const b = await actor();
  await asUser(a, "insert into tasks(title) values('Dossier Azur')");
  await asUser(a, "insert into notes(title,body) values('Repère A',$1)", [
    "Été\nà Québec",
  ]);
  await asUser(
    a,
    "insert into expenses(label,amount_cents) values('Taxi',1250)",
  );
  await asUser(
    a,
    "insert into events(title,starts_at,ends_at) values('Yoga',now(),now()+interval '30 minutes')",
  );
  const data = (await space(a))!;
  assert.equal(data.tasks[0].priority, "normal");
  assert.equal(data.notes[0].body, "Été\nà Québec");
  for (const table of ["tasks", "notes", "expenses", "events"]) {
    const [{ id }] = await asUser(a, `select id from ${table}`);
    assert.deepEqual(
      await asUser(b, `select * from ${table} where id=$1`, [id]),
      [],
    );
    const field = table === "expenses" ? "label" : "title";
    assert.deepEqual(
      await asUser(
        b,
        `update ${table} set ${field}='Interdit' where id=$1 returning id`,
        [id],
      ),
      [],
    );
    await assert.rejects(
      asUser(a, `update ${table} set owner_id=$1`, [b.sub]),
      { code: "42501" },
    );
    await assert.rejects(asUser(a, `update ${table} set version=4`), {
      code: "42501",
    });
    await assert.rejects(asUser(a, `delete from ${table}`), { code: "42501" });
  }
  assert.deepEqual(await space(a), data);
  assert.deepEqual((await space(b))?.notes, []);
  assert.deepEqual(
    await asUser(
      a,
      "update tasks set status='done' where version=1 returning version",
    ),
    [{ version: 2 }],
  );
  assert.deepEqual(
    await asUser(
      a,
      "update tasks set status='pending' where version=1 returning version",
    ),
    [],
  );
  await assert.rejects(
    asUser(b, "insert into notes(owner_id,title) values($1,'Interdit')", [
      a.sub,
    ]),
    {
      code: "42501",
    },
  );
  await assert.rejects(asUser(b, "update profiles set is_demo=true"), {
    code: "42501",
  });
  await assert.rejects(asUser(a, "update profiles set created_at=now()"), {
    code: "42501",
  });
  await assert.rejects(asUser(a, "select * from auth.sessions"), {
    code: "42501",
  });
});

test("R06 : révocation de session immédiate, même avec des claims encore présents", async () => {
  const a = await actor();
  const b = await actor();
  const id = randomUUID();
  await preview(a, id);
  await asUser(a, "insert into notes(title) values('Repère A')");
  await db.query("delete from auth.sessions where id=$1", [a.session_id]);
  for (const claims of [a, { ...a, session_id: b.session_id }]) {
    assert.equal(await space(claims), null);
    assert.deepEqual(await asUser(claims, "select * from notes"), []);
    assert.deepEqual(
      await asUser(claims, "select nova_command($1) as command", [id]),
      [{ command: null }],
    );
    assert.deepEqual(await preview(claims, id), { status: "unauthorized" });
    await assert.rejects(
      asUser(claims, "insert into tasks(title) values('Expiré')"),
      { code: "42501" },
    );
  }
});

test("R29 : deux démos, deux jeux de données distincts sans écriture directe", async () => {
  const a = await actor(true);
  const b = await actor(true);
  const first = (await space(a))!;
  const second = (await space(b))!;
  assert.equal(first.profile.is_demo, true);
  assert.equal(first.tasks.length, 2);
  assert.equal(first.notes.length, 2);
  for (const row of [...first.tasks, ...first.notes])
    assert.equal(row.owner_id, a.sub);
  for (const row of [...second.tasks, ...second.notes])
    assert.equal(row.owner_id, b.sub);
  assert.notEqual(first.tasks[0].id, second.tasks[0].id);
  await assert.rejects(
    asUser(a, "insert into tasks(title) values('Hors démo')"),
    { code: "42501" },
  );
  assert.deepEqual(
    await asUser(a, "update notes set body='Donnée privée' returning id"),
    [],
  );
  assert.equal(await space({ ...a, is_anonymous: false }), null);
});

test("R30 : aucune donnée personnelle dans les traces et purge après sept jours", async () => {
  const a = await actor();
  await asUser(a, "insert into notes(title) values('PRIVE-5941')");
  await preview(a, randomUUID());
  const traces = (
    await db.query<Record<string, unknown>>("select * from nova_private.traces")
  ).rows;
  assert.ok(traces.length > 0);
  assert.deepEqual(Object.keys(traces[0]).sort(), [
    "created_at",
    "duration_ms",
    "operation",
    "result",
  ]);
  assert.ok(!JSON.stringify(traces).includes("PRIVE-5941"));
  await assert.rejects(asUser(a, "select * from nova_private.traces"), {
    code: "42501",
  });
  await assert.rejects(asUser(a, "select nova_private.purge_expired()"), {
    code: "42501",
  });
  await db.exec(`insert into nova_private.traces(operation,duration_ms,result,created_at)
    values ('preview',1,'completed',now()-interval '7 days'), ('preview',1,'completed',now()-interval '6 days');
    select nova_private.purge_expired();`);
  assert.equal(
    (await db.query("select * from nova_private.traces")).rows.length,
    traces.length + 1,
  );
});

test("R31 : clé par propriétaire, rejeu identique, conflit et annulation transactionnelle", async () => {
  const a = await actor();
  const b = await actor();
  const id = randomUUID();
  const results = await Promise.all([
    preview(a, id),
    preview(a, id),
    preview(a, id),
  ]);
  assert.deepEqual(results.map((r) => r.replayed).sort(), [false, true, true]);
  assert.equal((await preview(a, id, "b".repeat(64))).status, "conflict");
  assert.equal((await preview(a, id, undefined, "events")).status, "conflict");
  assert.deepEqual(
    await asUser(b, "select nova_command($1) as command", [id]),
    [{ command: null }],
  );
  assert.deepEqual(
    await asUser(a, "select nova_command($1) as command", [id]),
    [{ command: { status: "completed", request_id: id, target: "notes" } }],
  );
  assert.equal((await preview(b, id)).replayed, false);
  assert.equal((await asUser(a, "select request_id from commands")).length, 1);
  const aborted = randomUUID();
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify(a),
      ]);
      await tx.query("select nova_preview($1,$2,'notes')", [
        aborted,
        "a".repeat(64),
      ]);
      await tx.query(
        "insert into expenses(label,amount_cents) values('Taxi',0)",
      );
    }),
    { code: "23514" },
  );
  assert.deepEqual(
    await asUser(a, "select nova_command($1) as command", [aborted]),
    [{ command: null }],
  );
});

test("R33 : 5 commandes par minute et 10 par démo, hors rejeux", async () => {
  const a = await actor(true);
  const id = randomUUID();
  await preview(a, id);
  for (let i = 0; i < 4; i++)
    assert.equal((await preview(a, randomUUID())).status, "completed");
  assert.equal((await preview(a, randomUUID())).status, "rate_limited");
  assert.equal((await preview(a, id)).replayed, true);
  await db.query(
    "update commands set created_at=now()-interval '1 minute' where owner_id=$1",
    [a.sub],
  );
  for (let i = 0; i < 5; i++)
    assert.equal((await preview(a, randomUUID())).status, "completed");
  assert.equal((await preview(a, randomUUID())).status, "quota_exceeded");
  assert.equal((await preview(a, id)).replayed, true);
  assert.equal((await asUser(a, "select request_id from commands")).length, 10);
});

test("R55 : blocage des écritures directes et des signatures et cibles invalides", async () => {
  const a = await actor(true);
  await assert.rejects(asUser(a, "insert into commands default values"), {
    code: "42501",
  });
  await assert.rejects(asUser(a, "select signature from commands"), {
    code: "42501",
  });
  await assert.rejects(asUser(a, "delete from commands"), { code: "42501" });
  assert.equal(
    (await preview(a, randomUUID(), "texte brut")).status,
    "invalid",
  );
  assert.equal(
    (await preview(a, randomUUID(), undefined, "https://example.test")).status,
    "invalid",
  );
  assert.deepEqual(await asUser(a, "select request_id from commands"), []);
});

test("Expiration de la démo à 24 h avant purge, sans toucher aux comptes privés", async () => {
  const a = await actor(true);
  const b = await actor();
  const id = randomUUID();
  await preview(a, id);
  await db.query(
    "update profiles set created_at = now()-interval '24 hours' where user_id in ($1,$2)",
    [a.sub, b.sub],
  );
  assert.equal(await space(a), null);
  assert.deepEqual(await asUser(a, "select * from tasks"), []);
  assert.deepEqual(
    await asUser(a, "select nova_command($1) as command", [id]),
    [{ command: null }],
  );
  assert.equal((await preview(a, randomUUID())).status, "unauthorized");
  await db.exec("select nova_private.purge_expired()");
  for (const table of [
    "auth.users",
    "auth.sessions",
    "profiles",
    "commands",
    "notes",
    "tasks",
  ]) {
    const field =
      table === "auth.users"
        ? "id"
        : table === "auth.sessions" || table === "profiles"
          ? "user_id"
          : "owner_id";
    assert.deepEqual(
      (await db.query(`select * from ${table} where ${field}=$1`, [a.sub]))
        .rows,
      [],
    );
  }
  assert.equal((await space(b))?.profile.user_id, b.sub);
});

test("Les montants sont additionnés en cents, par profil et sur un intervalle semi-ouvert", async () => {
  const a = await actor();
  const b = await actor();
  await asUser(
    a,
    `insert into expenses(label,amount_cents,spent_on) values
    ('Café',450,'2027-01-15'),('Transport',1250,'2027-01-15'),('Hors période',500,'2027-01-16')`,
  );
  await asUser(
    b,
    "insert into expenses(label,amount_cents,spent_on) values('Autre',100,'2027-01-15')",
  );
  const sql =
    "select nova_total_cents('2027-01-15','2027-01-16')::int as cents";
  assert.deepEqual(await asUser(a, sql), [{ cents: 1700 }]);
  assert.deepEqual(await asUser(b, sql), [{ cents: 100 }]);
  await assert.rejects(
    asUser(
      a,
      "insert into expenses(label,amount_cents,currency) values('Devise',1,'USD')",
    ),
    { code: "23503" },
  );
  await assert.rejects(
    asUser(
      a,
      "insert into events(title,starts_at,ends_at) values('Inversé',now(),now())",
    ),
    { code: "23514" },
  );
});
