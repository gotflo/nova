import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assistant } from "../src/assistant.ts";
import { connect, openBench, passwords, type Bench } from "./session.ts";

// Base réelle en mémoire, seul le modèle est remplacé par une réponse fixée.
let bench: Bench;
let answer: unknown;
let calls = 0;
before(async () => {
  bench = await openBench();
});
after(() => bench.close());

async function session(name: "a" | "b" = "b") {
  const planner = async () => {
    calls++;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const opened = await connect(bench, planner, name);
  return {
    ...opened,
    say: (text: string, plan: unknown, request_id?: string) => {
      answer = plan;
      return opened.ask(text, request_id);
    },
  };
}
const run = (...actions: object[]) => ({ decision: "executer", actions });
const create = (title: string, more = {}) =>
  run({ name: "create_task", title, ...more });
const status = (code: number) => (error: unknown) =>
  (error as { status?: number }).status === code;

test("R19 : créer puis « donne-lui » ne change que la dernière tâche", async () => {
  const s = await session();
  const first = await s.say(
    "Crée la tâche Payer le loyer",
    create("Payer le loyer"),
  );
  assert.equal(first.decision, "executer");
  assert.match(first.message, /Payer le loyer/);
  await s.say("Ajoute Arroser les plantes", create("Arroser les plantes"));
  const high = { name: "update_task", reference: "@last", priority: "high" };
  await s.say("Donne-lui une priorité élevée", run(high));
  const tasks = (await s.space()).tasks;
  assert.equal(
    tasks.find((t) => t.title === "Payer le loyer")?.priority,
    "normal",
  );
  assert.equal(
    tasks.find((t) => t.title === "Arroser les plantes")?.priority,
    "high",
  );
  await s.reset();
  assert.equal(
    (await s.say("Donne-lui une priorité basse", run(high))).decision,
    "preciser",
  );
});

test("un nom prononcé passe avant la dernière tâche proposée par le modèle", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Ranger le garage" });
  await s.act({ name: "create_task", title: "Garage" });
  await s.say("Ajoute Plier le linge", create("Plier le linge"));
  const done = run({ name: "update_task", reference: "@last", status: "done" });
  await s.say("Termine la tâche ranger le garage", done);
  const closed = async () =>
    (await s.space()).tasks
      .filter((task) => task.status === "done")
      .map((task) => task.title);
  assert.ok((await closed()).includes("Ranger le garage"));
  assert.ok(!(await closed()).includes("Plier le linge"));
  const before = await closed();
  // Un nom plus long que le titre connu ne vise personne.
  const vague = await s.say("Termine la tâche garage du voisin", done);
  assert.equal(vague.decision, "preciser");
  const invented = await s.say(
    "Termine la tâche du salon",
    run({ name: "update_task", reference: "Garage", status: "done" }),
  );
  assert.equal(invented.decision, "preciser");
  assert.deepEqual(await closed(), before);
  await s.remove("Ranger le garage", "Garage", "Plier le linge");
});

test("une tâche créée puis précisée dans la même phrase ne touche pas la précédente", async () => {
  const s = await session("a");
  await s.say("Ajoute Laver les vitres", create("Laver les vitres"));
  const reply = await s.say(
    "Crée la tâche tondre le gazon et mets-la en priorité élevée",
    run(
      { name: "create_task", title: "Tondre le gazon" },
      { name: "update_task", reference: "@last", priority: "high" },
    ),
  );
  assert.equal(reply.decision, "executer");
  const priority = async (title: string) =>
    (await s.space()).tasks.find((task) => task.title === title)?.priority;
  assert.equal(await priority("Tondre le gazon"), "high");
  assert.equal(await priority("Laver les vitres"), "normal");
  await s.remove("Tondre le gazon", "Laver les vitres");
});

test("le modèle se charge à part, et seulement parmi les deux modèles permis", async () => {
  const { gateway } = bench;
  const { token } = (await gateway.login("b@example.test", passwords.b))!;
  const loaded: string[] = [];
  const planner = Object.assign(async () => ({}), {
    prepare: async (model: string) => {
      if (loaded.push(model) > 1) throw new Error("arrêt");
    },
  });
  const service = assistant(gateway, planner);
  const prepare = (model: string) =>
    service.handle(token, "", "model", { model });
  assert.deepEqual(await prepare("qwen3.5:9b"), { ready: true });
  await assert.rejects(prepare("autre"), status(400));
  await assert.rejects(prepare("qwen3.5:4b"), status(503));
  assert.deepEqual(loaded, ["qwen3.5:9b", "qwen3.5:4b"]);
});

test("R20 : deux noms identiques suspendent la demande jusqu'au choix", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Devis", due_date: "2027-04-08" });
  await s.act({ name: "create_task", title: "Devis", due_date: "2027-04-09" });
  const done = run({ name: "update_task", reference: "devis", status: "done" });
  const question = await s.say("Termine la tâche devis", done);
  assert.equal(question.decision, "preciser");
  assert.equal(question.choices?.length, 2);
  assert.ok((await s.space()).tasks.every((task) => task.status === "pending"));
  const later = question.choices!.find(
    (choice) => choice.detail === "9 avril 2027",
  )!;
  await assert.rejects(s.choose(randomUUID()), status(409));
  assert.equal((await s.choose(later.id)).decision, "executer");
  const closed = (await s.space()).tasks.filter(
    (task) => task.status === "done",
  );
  assert.deepEqual(
    closed.map((task) => task.id),
    [later.id],
  );
  await assert.rejects(s.choose(later.id), status(409));
});

test("un nom approchant est proposé, jamais modifié d'office", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Réserver le chalet" });
  const reply = await s.say(
    "Termine chalet",
    run({ name: "update_task", reference: "chalet", status: "done" }),
  );
  assert.equal(reply.decision, "preciser");
  assert.deepEqual(
    reply.choices?.map((choice) => choice.title),
    ["Réserver le chalet"],
  );
});

test("R10 et R11 : annuler garde la tâche, confirmer la retire une seule fois", async () => {
  const s = await session();
  await s.act({ name: "create_task", title: "Vieille facture" });
  const remove = { decision: "confirmer", reference: "Vieille facture" };
  const first = await s.say("Supprime Vieille facture", remove);
  assert.equal(first.confirmation?.title, "Vieille facture");
  await s.confirm(first.confirmation!.token, false);
  const second = await s.say("Supprime Vieille facture", remove);
  await assert.rejects(s.confirm(first.confirmation!.token, true), status(409));
  const has = async () =>
    (await s.space()).tasks.some((task) => task.title === "Vieille facture");
  assert.equal(await has(), true);
  // Le jeton refusé ci-dessus n'annule pas la demande en cours.
  assert.equal(
    (await s.confirm(second.confirmation!.token, true)).decision,
    "executer",
  );
  assert.equal(await has(), false);
  await assert.rejects(
    s.confirm(second.confirmation!.token, true),
    status(409),
  );
});

test("une valeur absente de la demande n'est jamais écrite", async () => {
  const s = await session();
  const count = (await s.space()).tasks.length;
  const reply = await s.say("Ajoute une tâche", create("Acheter du lait"));
  assert.equal(reply.decision, "preciser");
  for (const plan of [
    { decision: "executer", actions: [] },
    { a: 1 },
    run({ name: "pay" }),
  ])
    assert.equal((await s.say("Demande étrange", plan)).decision, "preciser");
  assert.equal((await s.space()).tasks.length, count);
});

test("R31 à R33 : panne du modèle, reprise sans doublon et limite de cinq demandes", async () => {
  const s = await session();
  const id = randomUUID();
  await s.say("Crée la tâche Courriel unique", create("Courriel unique"), id);
  const before = calls;
  const again = await s.say(
    "Crée la tâche Courriel unique",
    create("Courriel unique"),
    id,
  );
  assert.match(again.message, /déjà traitée/);
  assert.equal(calls, before);
  const same = (await s.space()).tasks.filter(
    (task) => task.title === "Courriel unique",
  );
  assert.equal(same.length, 1);
  await assert.rejects(s.say("Autre texte", {}, id), status(409));
  const broken = randomUUID();
  await assert.rejects(
    s.say("Ouvre mes notes", new Error("arrêt"), broken),
    status(503),
  );
  const state = await s.service.handle(s.token, "", "commands/" + broken);
  assert.equal((state as { status: string }).status, "cancelled");
  const joke = "Raconte-moi une blague";
  for (let n = 0; n < 3; n++) await s.say(joke, { decision: "refuser" });
  await assert.rejects(s.say(joke, { decision: "refuser" }), status(429));
  // Une politesse ne passe pas par le modèle, la limite ne la concerne pas.
  assert.equal((await s.ask("Merci")).message, "Avec plaisir.");
  assert.equal(
    (await s.act({ name: "create_task", title: "À la main" })).decision,
    "executer",
  );
});

test("la journée fictive alimente le bilan du premier compte seulement", async () => {
  const a = await session("a");
  const reply = await a.say(
    "Quel est mon programme ?",
    run({ name: "get_day" }),
  );
  assert.match(reply.message, /1 tâche à faire, 1 rendez-vous et 20,00 \$/);
  assert.equal(reply.target, "today");
  const b = await session("b");
  assert.equal((await b.space()).day.total_cents, 0);
  b.service.close(b.token);
  await bench.gateway.logout(b.token);
  await assert.rejects(b.say("Ouvre mes notes", {}), status(401));
});
