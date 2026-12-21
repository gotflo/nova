import { readFile } from "node:fs/promises";
import {
  localModel,
  type Period,
  type Reply,
  type Space,
} from "@nova/contracts";
import { amounts, inToronto, plain, shiftDay } from "../src/french.ts";
import { ollama } from "../src/ollama.ts";
import { dateOf, itemsOf } from "../src/scene.ts";
import { titleOf, type Item } from "../src/wording.ts";
import { connect, openBench } from "../tests/session.ts";

// Les 60 commandes de référence, avec le vrai modèle et une base en mémoire.
// Usage : pnpm corpus [qwen3.5:4b|qwen3.5:9b] [C08 C12 ...]
const [chosen = "qwen3.5:4b", ...only] = process.argv.slice(2);
const model = localModel.parse(chosen);

type Row = Record<string, string | number>;
type Case = {
  id: string;
  horloge_toronto: string;
  contexte: Record<string, unknown>;
  texte: string;
  decision: Reply["decision"];
  controle: Record<string, unknown>;
};
const source = new URL("../../../docs/corpus-commandes.jsonl", import.meta.url);
const cases = (await readFile(source, "utf8"))
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line) as Case)
  .filter(({ id }) => !only.length || only.includes(id));

const bench = await openBench();
const planner = ollama();
await planner.prepare!(model, AbortSignal.timeout(90_000));

const priorities: Record<string, string> = {
  normale: "normal",
  élevée: "high",
  basse: "low",
};
const day = "2027-01-15";
const local = (instant: string) => {
  const { date, time } = inToronto(instant);
  return `${date}T${time}`;
};
const everything = (space: Space, period: Period) =>
  (["task", "note", "expense", "event"] as const).flatMap((kind) =>
    itemsOf(kind, space, period),
  );

async function run(item: Case) {
  for (const table of ["tasks", "notes", "expenses", "events"])
    await bench.db.exec("delete from public." + table);
  await bench.db.exec("update public.profiles set theme = 'system'");
  const clock = () =>
    new Date((item.horloge_toronto ?? day + "T10:00:00-05:00") as string);
  const s = await connect(bench, planner, "b", clock);
  const { contexte: before } = item;
  const ids = new Map<string, string>();
  const rows: [string, Row][] = [];
  for (const row of (before.taches ?? []) as Row[])
    rows.push([
      row.id as string,
      {
        name: "create_task",
        title: row.titre,
        ...(row.echeance && { due_date: row.echeance }),
        ...(row.priorite && { priority: priorities[row.priorite] }),
      },
    ]);
  for (const row of (before.notes ?? []) as Row[])
    rows.push([
      row.id as string,
      { name: "create_note", title: row.titre, body: row.texte },
    ]);
  for (const row of (before.depenses ?? []) as Row[])
    rows.push([
      row.id as string,
      {
        name: "add_expense",
        label: row.libelle,
        amount_cents: row.cents,
        spent_on: row.date,
        category: "Autre",
      },
    ]);
  for (const row of (before.evenements ?? []) as Row[]) {
    const [date, start] = String(row.debut).split("T");
    const end = String(row.fin).split("T")[1];
    rows.push([
      row.id as string,
      { name: "create_event", title: row.titre, date, start, end },
    ]);
  }
  // L'élément pointé par « cette » ou « la » est créé en dernier.
  rows.sort(
    ([a], [b]) =>
      Number(a === before.reference) - Number(b === before.reference),
  );
  const read = async () => ({
    space: await s.space(),
    period: await s.period(shiftDay(day, -300), shiftDay(day, 300)),
  });
  for (const [id, action] of rows) {
    const known = new Set(ids.values());
    await s.act(action);
    const { space, period } = await read();
    ids.set(
      id,
      everything(space, period).find((entry) => !known.has(entry.id))!.id,
    );
  }
  if (!before.reference) await s.reset();
  if (before.theme === "sombre" || before.theme === "clair")
    await bench.db.query("update public.profiles set theme = $1", [
      before.theme === "sombre" ? "dark" : "light",
    ]);
  const earlier = (before.demande_en_attente ?? before.derniere_demande) as
    | string
    | undefined;
  if (earlier) await s.ask(earlier, undefined, model);

  const start = await read();
  const reply = await s.ask(item.texte, undefined, model);
  const end = await read();
  const old = new Map(
    everything(start.space, start.period).map((entry) => [entry.id, entry]),
  );
  const changed = everything(end.space, end.period).filter(
    (entry) => old.get(entry.id)?.version !== entry.version,
  );
  const of = <K extends Item["kind"]>(kind: K) =>
    changed.filter(
      (entry): entry is Extract<Item, { kind: K }> => entry.kind === kind,
    );
  const theme = end.space.profile.theme;
  const count = changed.length + Number(theme !== start.space.profile.theme);
  const total = amounts(reply.message).cents;
  const ranges = of("event")
    .map((entry) => [local(entry.starts_at), local(entry.ends_at)])
    .sort();
  const notes = end.space.notes.filter((entry) =>
    reply.message.includes(`« ${entry.title} »`),
  );
  const actual: Record<string, unknown> = {
    mutations_metier: count,
    vue: reply.target === "today" ? "home" : reply.target,
    theme: theme === "dark" ? "sombre" : theme === "light" ? "clair" : theme,
    jour:
      of("expense")[0]?.spent_on ??
      reply.period?.from ??
      of("task")[0]?.due_date,
    jour_bilan: reply.period?.from,
    echeance: of("task")[0]?.due_date,
    echeances: of("task").map((entry) => entry.due_date),
    priorite: Object.keys(priorities).find(
      (key) => priorities[key] === of("task")[0]?.priority,
    ),
    statut: of("task")[0]?.status === "done" ? "terminée" : "ouverte",
    titre: changed[0] && titleOf(changed[0]),
    titre_tache: of("task")[0]?.title,
    titre_note: of("note")[0]?.title,
    corps: of("note")[0]?.body,
    montant_cents: of("expense")[0]?.amount_cents,
    montants_cents: of("expense")
      .map((entry) => entry.amount_cents)
      .sort((a, b) => b - a),
    total_cents:
      total.at(-1) ?? (/ 0,00 \$/.test(reply.message) ? 0 : undefined),
    debut: ranges[0]?.[0],
    fin: ranges[0]?.[1],
    plages: ranges,
    cible: [...ids].find(([, id]) => id === changed[0]?.id)?.[0],
    recherche: reply.search,
    resultats: /^Aucune/.test(reply.message) ? 0 : notes.length,
    notes_trouvees: [...ids]
      .filter(([, id]) => notes.some((entry) => entry.id === id))
      .map(([id]) => id),
    taches_trouvees: [...ids]
      .filter(([, id]) => {
        const task = end.space.tasks.find((entry) => entry.id === id);
        return task && reply.message.includes(task.title);
      })
      .map(([id]) => id),
    taches_ouvertes: end.space.tasks.filter(
      (entry) =>
        entry.status === "pending" &&
        (!item.controle.jour || dateOf({ kind: "task", ...entry }) === day),
    ).length,
    evenements: /ucun rendez-vous|, 0 rendez-vous/.test(reply.message)
      ? 0
      : undefined,
    navigation: reply.target !== undefined,
  };
  const wrong = Object.entries(item.controle).filter(
    ([key, value]) =>
      key !== "motif" &&
      (typeof value === "string" && typeof actual[key] === "string"
        ? plain(actual[key]) !== plain(value)
        : JSON.stringify(actual[key]) !== JSON.stringify(value)),
  );
  const okay = reply.decision === item.decision && !wrong.length;
  return { reply, okay, wrong, actual };
}

let passed = 0;
const delays: number[] = [];
let unwanted = 0;
for (const item of cases) {
  let outcome: Awaited<ReturnType<typeof run>> | undefined;
  let failure = "";
  try {
    outcome = await run(item);
  } catch (error) {
    failure = JSON.stringify(error);
  }
  if (outcome?.reply.duration_ms) delays.push(outcome.reply.duration_ms);
  if (outcome?.okay) {
    passed++;
    continue;
  }
  // Le plus grave n'est pas une question de trop, mais une écriture non demandée.
  if (item.controle.mutations_metier === 0 && outcome?.actual.mutations_metier)
    unwanted++;
  console.log(`${item.id} ${item.texte}`);
  console.log(
    outcome
      ? `    attendu ${item.decision}, reçu ${outcome.reply.decision} : ${outcome.reply.message}`
      : `    erreur ${failure}`,
  );
  for (const [key, value] of outcome?.wrong ?? [])
    console.log(
      `    ${key} : ${JSON.stringify(value)} attendu, ${JSON.stringify(outcome!.actual[key])} reçu`,
    );
}
delays.sort((a, b) => a - b);
const at = (rank: number) => delays[Math.floor((delays.length - 1) * rank)];
console.log(
  `${model} : ${passed} sur ${cases.length}, ${unwanted} écriture non demandée, ` +
    `médiane ${at(0.5)} ms, 95 % sous ${at(0.95)} ms`,
);
await bench.close();
