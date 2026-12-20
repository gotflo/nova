// Banc local uniquement. Ne reçoit aucune identité ou clé d'un service distant.
import { PGlite } from "@electric-sql/pglite";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Gateway } from "../../../supabase/functions/_shared/api.ts";

const local = new URL("../../../.local/", import.meta.url);
const sql = new URL("../../../supabase/", import.meta.url);
const secret = () => randomBytes(32).toString("base64url");

export type Accounts = { a: string; b: string };
export async function getAccounts(): Promise<Accounts> {
  await mkdir(local, { recursive: true, mode: 0o700 });
  const file = new URL("comptes-recette.json", local);
  try {
    await writeFile(
      file,
      JSON.stringify({ a: secret(), b: secret() }, null, 2),
      { flag: "wx", mode: 0o600 },
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const values = JSON.parse(await readFile(file, "utf8"));
  if (
    typeof values.a !== "string" ||
    typeof values.b !== "string" ||
    values.a === values.b ||
    values.a.length < 16 ||
    values.b.length < 16
  )
    throw new Error("Comptes de recette invalides.");
  return values;
}

export async function migrate(db: PGlite) {
  await db.exec(await readFile(new URL("local/bootstrap.sql", sql), "utf8"));
  await db.exec(
    "create table if not exists auth.nova_migrations(name text primary key)",
  );
  const files = (await readdir(new URL("migrations/", sql)))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const name of files) {
    const body = await readFile(new URL("migrations/" + name, sql), "utf8");
    await db.transaction(async (tx) => {
      const applied = await tx.query(
        "select 1 from auth.nova_migrations where name=$1",
        [name],
      );
      if (applied.rows.length) return;
      await tx.exec(body);
      await tx.query("insert into auth.nova_migrations values($1)", [name]);
    });
  }
}

export async function fixtures(accounts: Accounts, persist = false) {
  const db = new PGlite(
    persist ? fileURLToPath(new URL("pglite", local)) : undefined,
  );
  await migrate(db);
  // Aucun jeton opaque ne survit au redémarrage de ce serveur de recette.
  await db.exec("delete from auth.sessions");
  const users = new Map<string, { id: string; password: string }>();
  for (const name of ["a", "b"] as const) {
    const email = name + "@example.test";
    const id = await db.transaction(async (tx) => {
      const result = await tx.query<{ id: string }>(
        "select id from auth.users where email=$1",
        [email],
      );
      if (result.rows[0]) return result.rows[0].id;
      const id = randomUUID();
      await tx.query("insert into auth.users (id,email) values ($1,$2)", [
        id,
        email,
      ]);
      if (name === "a") {
        await tx.query(
          "insert into public.notes(owner_id,title,body) values ($1,'Repère A','Note privée du premier compte de recette.')",
          [id],
        );
        await tx.query(
          "insert into public.tasks(owner_id,title) values ($1,'Dossier Azur')",
          [id],
        );
      }
      return id;
    });
    users.set(email, { id, password: accounts[name] });
  }
  const sessions = new Map<
    string,
    { id: string; sid: string; expires: number }
  >();
  const cleanup = async () => {
    for (const [key, session] of sessions)
      if (session.expires <= Date.now()) sessions.delete(key);
    await db.exec(
      "delete from auth.sessions where created_at<=now()-interval '1 hour'; select nova_private.purge_expired()",
    );
  };
  await cleanup();
  const maintenance = setInterval(
    () =>
      void cleanup().catch(() =>
        console.error("Maintenance locale interrompue."),
      ),
    300_000,
  );
  maintenance.unref();
  const active = (token: string) => {
    const session = sessions.get(token);
    return session && session.expires > Date.now() ? session : null;
  };

  // Seuls ces trois appels paramétrés sont accessibles au navigateur.
  const invoke = async (token: string, statement: string, params: string[]) => {
    const session = active(token);
    if (!session) return null;
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          sub: session.id,
          session_id: session.sid,
          is_anonymous: false,
          role: "authenticated",
        }),
      ]);
      const data = await tx.query<{ value: unknown }>(statement, params);
      return data.rows[0]?.value;
    });
  };

  const gateway: Gateway = {
    async login(email, password) {
      const account = users.get(email.trim().toLowerCase());
      const expected = Buffer.from(account?.password ?? accounts.a);
      const given = Buffer.from(password);
      if (
        given.length !== expected.length ||
        !timingSafeEqual(given, expected) ||
        !account
      )
        return null;
      const token = secret();
      const sid = randomUUID();
      await db.query("insert into auth.sessions(id,user_id) values ($1,$2)", [
        sid,
        account.id,
      ]);
      sessions.set(token, {
        id: account.id,
        sid,
        expires: Date.now() + 3600000,
      });
      return { token, expiresIn: 3600 };
    },
    async anonymous() {
      return null;
    },
    async verify(token) {
      const state = active(token);
      return state ? { id: state.id, isDemo: false } : null;
    },
    async logout(token) {
      const state = sessions.get(token);
      sessions.delete(token);
      if (state)
        await db.query("delete from auth.sessions where id=$1", [state.sid]);
    },
    space: (token) => invoke(token, "select public.nova_space() as value", []),
    preview: (token, p) =>
      invoke(token, "select public.nova_preview($1,$2,$3) as value", [
        p.p_request_id,
        p.p_signature,
        p.p_target,
      ]),
    command: (token, id) =>
      invoke(token, "select public.nova_command($1) as value", [id]),
  };

  return {
    gateway,
    db,
    close: async () => {
      clearInterval(maintenance);
      sessions.clear();
      await db.close();
    },
  };
}
