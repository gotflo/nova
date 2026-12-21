import assert from "node:assert/strict";
import { test } from "node:test";
import { ollama } from "../src/ollama.ts";

const model = "qwen3.5:4b" as const;
const ask = { model, text: "Bonjour", today: "2027-01-15" };
/** Un faux Ollama : il note ce qu'il reçoit et renvoie la réponse prévue. */
function bench(content: unknown, extra: object = {}, status = 200) {
  const seen: { url: string; init: RequestInit; body: any }[] = [];
  const planner = ollama(async (url, init = {}) => {
    seen.push({ url: String(url), init, body: JSON.parse(String(init.body)) });
    return Response.json(
      {
        done: true,
        model,
        message: { content: JSON.stringify(content) },
        ...extra,
      },
      { status },
    );
  });
  return { planner, seen };
}
const signal = AbortSignal.timeout(5000);

test("le modèle reste sur la boucle locale, sans repli ni redirection", async () => {
  const { planner, seen } = bench({ decision: "preciser" });
  await planner({ ...ask, signal });
  await planner.prepare!(model, signal);
  for (const { url, init } of seen) {
    assert.match(url, /^http:\/\/127\.0\.0\.1:1143[45]\/api\/chat$/);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
  }
  assert.deepEqual(seen[1].body.messages, []);
  // Un modèle hors de la liste fermée ne part jamais.
  await assert.rejects(planner({ ...ask, model: "autre" as never, signal }));
  assert.equal(seen.length, 2);
});

test("les champs étrangers à une action sont retirés, rien d'autre ne change", async () => {
  const { planner } = bench({
    decision: "executer",
    actions: [
      {
        name: "create_event",
        title: "Bilan",
        due_date: "2024-05-17",
        priority: "low",
      },
      { name: "sum_expenses", date: "2027-01-15" },
      { name: "invente", title: "Bilan" },
    ],
  });
  assert.deepEqual(await planner({ ...ask, signal }), {
    decision: "executer",
    actions: [
      { name: "create_event", title: "Bilan" },
      { name: "sum_expenses" },
      { name: "invente" },
    ],
  });
});

test("une réponse coupée, trop longue, illisible ou en panne est refusée", async () => {
  const plan = { decision: "preciser" };
  for (const { planner } of [
    bench(plan, { done: false }),
    bench(plan, { done_reason: "length" }),
    bench(plan, { model: "qwen3.5:9b" }),
    bench(plan, { message: { content: "x".repeat(12_001) } }),
    bench(plan, { message: { content: "pas du JSON" } }),
    bench(plan, {}, 500),
  ])
    await assert.rejects(planner({ ...ask, signal }));
});
