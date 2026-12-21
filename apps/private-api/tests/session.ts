import { randomUUID } from "node:crypto";
import type { Model, Period, Reply, Space } from "@nova/contracts";
import { assistant } from "../src/assistant.ts";
import { fixtures } from "../src/fixture.ts";
import type { Planner } from "../src/ollama.ts";

export const passwords = {
  a: "recette-compte-a-1234",
  b: "recette-compte-b-1234",
};
export type Bench = Awaited<ReturnType<typeof fixtures>>;
export const openBench = () => fixtures(passwords);

/** Une connexion au banc, avec les mêmes chemins que le navigateur. */
export async function connect(
  bench: Bench,
  planner: Planner,
  name: "a" | "b" = "b",
  clock?: () => Date,
) {
  const { gateway } = bench;
  const { token } = (await gateway.login(
    name + "@example.test",
    passwords[name],
  ))!;
  const service = assistant(gateway, planner, clock);
  const post = (path: string, body: object) =>
    service.handle(token, "", path, body) as Promise<Reply>;
  return {
    token,
    service,
    ask: (
      text: string,
      request_id: string = randomUUID(),
      model: Model = "qwen3.5:4b",
    ) => post("commands", { request_id, text, mode: "local", model }),
    act: (action: object) =>
      post("records", { request_id: randomUUID(), action }),
    choose: (id: string) => post("choices", { request_id: randomUUID(), id }),
    confirm: (token: string, accept: boolean) =>
      post("confirmations", { token, accept }),
    undo: (token: string) => post("undo", { request_id: randomUUID(), token }),
    reset: () => post("context", {}),
    space: async () => (await gateway.space(token)) as Space,
    period: (from: string, until: string) =>
      service.handle(token, "", `period/${from}/${until}`) as Promise<Period>,
    async remove(...titles: string[]) {
      for (const { id, version, title } of (await this.space()).tasks)
        if (titles.includes(title)) {
          const action = { name: "delete_task", id, version };
          const { confirmation } = await this.act(action);
          await this.confirm(confirmation!.token, true);
        }
    },
  };
}
