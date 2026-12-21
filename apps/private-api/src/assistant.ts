import { createHash, randomUUID } from "node:crypto";
import {
  choiceRequest,
  civil,
  commandStatus,
  confirmRequest,
  identifier,
  localCommand,
  localResult,
  manualRequest,
  itemRequest,
  itemSchema,
  modelRequest,
  periodLimit,
  periodSchema,
  planSchema,
  resetRequest,
  spaceSchema,
  undoRequest,
  type Kind,
  type Manual,
  type Model,
  type Plan,
  type Reply,
  type Space,
} from "@nova/contracts";
import type {
  Gateway,
  LocalHandler,
} from "../../../supabase/functions/_shared/api.ts";
import { bounds, place, Unsure } from "./agenda.ts";
import {
  again,
  agrees,
  amend,
  complete,
  courtesy,
  everyday,
  follows,
  leaves,
  pick,
  shopping,
  undoes,
} from "./dialogue.ts";
import { inToronto, shiftDay } from "./french.ts";
import type { Planner } from "./ollama.ts";
import { resolve } from "./resolve.ts";
import {
  itemsOf,
  type Action,
  type Asked,
  type Draft,
  type Resolution,
  type Span,
  type Wants,
  type Write,
} from "./scene.ts";
import * as wording from "./wording.ts";
import {
  detailOf,
  kinds,
  titleOf,
  type Item,
  type Reading,
} from "./wording.ts";

type Request = { request_id: string; signature: string; manual: boolean };
type Context = {
  touched: number;
  /** Ce dont on parle : oublié après cinq minutes, même si la conversation continue. */
  seen: number;
  last: Partial<Record<Kind, string>>;
  recent?: Kind;
  /** Dernière question posée, pour « et demain ? ». */
  asked?: Asked;
  choice?: Draft & { index: number; items: Item[]; until: number };
  question?: Draft & {
    index: number;
    wants: Wants;
    yes?: string;
    until: number;
  };
  approval?: Request & { token: string; item: Item };
  undo?: { token: string; actions: Action[]; names: string[]; until: number };
  /** Une demande à la fois par session, de la réservation à la réponse. */
  busy?: boolean;
  planning?: AbortController;
};
const draftOf = (plan: Plan, text: string, at: Date): Draft => ({
  plan,
  said: text,
  text,
  answers: {},
  fixed: {},
  at,
});

const contextLife = 5 * 60_000;
const planningLimit = 15_000;
// Le chargement du modèle se compte à part : environ 14 s pour le 4B, 22 s pour le 9B.
const loadingLimit = 60_000;
// Ce que la voix peut retrouver : un an et deux mois derrière, un an devant.
const reach = { back: 430, ahead: 366 };

const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Recrée un élément supprimé, avec tout son contenu. */
function restore(item: Item): Action {
  switch (item.kind) {
    case "task": {
      const { title, priority, due_date, status } = item;
      return { name: "create_task", title, priority, due_date, status };
    }
    case "note": {
      const { title, body } = item;
      return { name: "create_note", title, body };
    }
    case "expense": {
      const { label, amount_cents, spent_on, category } = item;
      const name = "add_expense";
      return { name, label, amount_cents, spent_on, category };
    }
    case "event": {
      const { title, starts_at, ends_at } = item;
      return { name: "create_event", title, ...utc({ starts_at, ends_at }) };
    }
  }
}
const utc = (slot: { starts_at: string; ends_at: string }) => ({
  starts_at: new Date(slot.starts_at).toISOString(),
  ends_at: new Date(slot.ends_at).toISOString(),
});

const changes = /^(?:create|add|update|delete|set)_/;
/** Ce qu'un lot a touché, pour dire ce qui est annulé. */
function namesOf(writes: Write[]) {
  const names = writes.flatMap(({ action, before }) => {
    const title = before ? titleOf(before) : (action.title ?? action.label);
    return typeof title === "string" ? [`« ${title} »`] : [];
  });
  return [...new Set(names)];
}

/** Les actions contraires, dans l'ordre inverse. Rien si l'état d'avant est inconnu. */
function inverse(
  writes: Write[],
  items: { kind: Kind; id: string }[],
  theme: Space["profile"]["theme"],
) {
  const left = [...items];
  const actions: Action[] = [];
  for (const { action, before } of writes) {
    if (action.name === "set_theme") {
      actions.unshift({ name: "set_theme", theme });
      continue;
    }
    if (!/^(?:create|add|update|delete)_/.test(action.name)) continue;
    const item = left.shift();
    if (!item) return [];
    if (/^(?:create|add)_/.test(action.name)) {
      actions.unshift({ name: "delete_" + item.kind, id: item.id, version: 1 });
      continue;
    }
    if (!before) return [];
    if (action.name.startsWith("delete_")) {
      actions.unshift(restore(before));
      continue;
    }
    const { name, id, version: _, ...fields } = action;
    const old: Record<string, unknown> = { ...before };
    if (before.kind === "event") Object.assign(old, utc(before));
    const previous = Object.keys(fields).map((field) => {
      const key = field === "append" ? "body" : field;
      return [key, old[key]];
    });
    actions.unshift({
      name,
      id,
      version: before.version + 1,
      ...Object.fromEntries(previous),
    });
  }
  return actions;
}

/**
 * Garde le contexte de chaque session, réserve la demande, appelle le modèle puis
 * laisse PostgreSQL écrire. Les règles de compréhension sont dans resolve.ts.
 */
export function assistant(
  gateway: Gateway,
  planner: Planner,
  clock = () => new Date(),
): LocalHandler {
  const contexts = new Map<string, Context>();
  const until = () => Date.now() + contextLife;
  // Un seul modèle se charge à la fois : le second attend son tour.
  let loading: Promise<unknown> = Promise.resolve();

  function contextOf(token: string) {
    const now = Date.now();
    for (const [key, value] of contexts)
      if (!value.busy && value.touched < now - contextLife)
        contexts.delete(key);
    const context: Context = contexts.get(token) ?? {
      touched: now,
      seen: now,
      last: {},
    };
    context.touched = now;
    if (context.seen < now - contextLife) {
      context.last = {};
      delete context.recent;
      delete context.asked;
    }
    for (const key of ["choice", "question", "undo"] as const)
      if ((context[key]?.until ?? now) < now) delete context[key];
    contexts.set(token, context);
    return context;
  }
  function forget(context: Context) {
    delete context.choice;
    delete context.question;
    delete context.approval;
  }
  function close(token: string) {
    contexts.get(token)?.planning?.abort();
    contexts.delete(token);
  }

  async function call(token: string, operation: string, payload: object) {
    if (!gateway.local) throw { status: 503 };
    const value = await gateway.local(token, operation, payload);
    if (value == null) throw { status: 401 };
    const result = localResult.parse(value);
    switch (result.status) {
      case "unauthorized":
        throw { status: 401 };
      case "not_found":
        throw { status: 404 };
      case "conflict":
        throw { status: 409 };
      case "invalid":
        throw { status: 422 };
      case "rate_limited":
        throw { status: 429 };
    }
    return result;
  }
  async function readSpace(token: string) {
    const value = await gateway.space(token);
    if (value == null) throw { status: 401 };
    return spaceSchema.parse(value);
  }
  async function readPeriod(token: string, from: string, until: string) {
    if (!gateway.period) throw { status: 503 };
    const value = await gateway.period(token, from, until);
    if (value == null) throw { status: 401 };
    return periodSchema.parse(value);
  }
  const reachable = (token: string, today: string) =>
    readPeriod(
      token,
      shiftDay(today, -reach.back),
      shiftDay(today, reach.ahead),
    );

  async function askDelete(
    token: string,
    context: Context,
    request: Request,
    item: Item,
  ): Promise<Reply> {
    const approval = { ...request, item, token: randomUUID() };
    await call(token, "prepare_delete", {
      ...request,
      kind: item.kind,
      id: item.id,
      version: item.version,
      confirmation_id: approval.token,
    });
    context.approval = approval;
    // Deux taxis le même mois : la date et le montant disent lequel part.
    const exact =
      item.kind === "note" || (item.kind === "task" && !item.due_date)
        ? ""
        : ` (${detailOf(item)})`;
    const title = titleOf(item);
    return {
      decision: "confirmer",
      message: `Supprimer ${kinds[item.kind].the} « ${title} »${exact} ?`,
      confirmation: { token: approval.token, title },
    };
  }

  /** Les réponses aux questions se lisent dans la base, une fois le lot écrit. */
  async function narrate(token: string, steps: (string | Reading)[]) {
    if (steps.every((step) => typeof step === "string")) return steps.join(" ");
    const space = await readSpace(token);
    const parts: string[] = [];
    for (const step of steps) {
      if (typeof step === "string") parts.push(step);
      else {
        const { name, span } = step;
        const period =
          span && name !== "list_tasks"
            ? await readPeriod(token, span.from, span.until)
            : undefined;
        parts.push(wording.answer(step, space, period));
      }
    }
    return parts.join(" ");
  }

  async function apply(
    token: string,
    context: Context,
    request: Request,
    ready: Omit<Extract<Resolution, { kind: "ready" }>, "kind">,
    theme: Space["profile"]["theme"],
    extra: object = {},
  ): Promise<Reply> {
    const { writes, steps, view, shown } = ready;
    const actions = writes.map(({ action }) => action);
    const result = await call(token, "apply", {
      ...request,
      ...extra,
      actions,
    });
    if (result.status === "overlap")
      return {
        decision: "preciser",
        message: "Ce créneau vient d'être pris. Aucune modification.",
      };
    if (result.status !== "completed") throw { status: 409 };
    const items = result.items ?? [];
    context.seen = Date.now();
    for (const { kind, id, name } of items) {
      if (!name.startsWith("delete_")) context.last[kind] = id;
      else if (context.last[kind] === id) delete context.last[kind];
      context.recent = kind;
    }
    if (shown) {
      context.last[shown.kind] = shown.id;
      context.recent = shown.kind;
    }
    // Une question entre-temps n'empêche pas d'annuler ce qui vient d'être écrit.
    const changed = writes.filter(({ action }) => changes.test(action.name));
    if (changed.length) delete context.undo;
    const back = result.replayed ? [] : inverse(writes, items, theme);
    if (back.length)
      context.undo = {
        token: randomUUID(),
        actions: back,
        names: namesOf(changed),
        until: until(),
      };
    const questions = steps.filter((step) => typeof step !== "string");
    const search = questions.find(({ name }) => name === "find_notes");
    context.asked = questions.at(-1);
    return {
      decision: "executer",
      // L'écriture a réussi : une lecture manquée ne doit pas faire croire l'inverse.
      message: await narrate(token, steps).catch(() => "C'est fait."),
      target: result.target,
      undo: back.length ? context.undo?.token : undefined,
      period: view,
      search: search?.query,
    };
  }

  async function revert(
    token: string,
    context: Context,
    request: Request,
  ): Promise<Reply> {
    const { undo } = context;
    if (!undo) throw { status: 409 };
    forget(context);
    delete context.undo;
    const result = await call(token, "apply", {
      ...request,
      undo: true,
      actions: undo.actions,
    });
    if (result.status === "overlap")
      return {
        decision: "refuser",
        message: "Ce créneau a été repris entre-temps. Aucune modification.",
      };
    if (result.status !== "completed") throw { status: 409 };
    context.last = {};
    context.seen = Date.now();
    for (const { kind, id, name } of result.items ?? [])
      if (!name.startsWith("delete_")) context.last[kind] = id;
    return {
      decision: "executer",
      message: undo.names.length
        ? `C'est annulé pour ${wording.list(undo.names)}. Tout est comme avant.`
        : "C'est annulé, tout est comme avant.",
    };
  }

  async function cancel(token: string, context: Context): Promise<Reply> {
    const { approval } = context;
    forget(context);
    if (approval) {
      const { request_id, signature } = approval;
      await call(token, "cancel", { request_id, signature });
    }
    return {
      decision: "refuser",
      message:
        "Aucune modification." +
        (approval ? ` « ${titleOf(approval.item)} » est toujours là.` : ""),
    };
  }

  /** Suite donnée à une demande comprise, qu'elle vienne de la voix ou d'un choix. */
  async function conclude(
    token: string,
    context: Context,
    request: Request,
    draft: Draft,
    carry?: Asked,
  ): Promise<Reply> {
    const { date: today } = inToronto(draft.at);
    const space = await readSpace(token);
    const outcome = resolve(draft.plan, {
      ...draft,
      today,
      now: clock().getTime(),
      space,
      period: await reachable(token, today),
      last: context.last,
      carry,
    });
    if (outcome.kind === "ready")
      return apply(token, context, request, outcome, space.profile.theme);
    if (outcome.kind === "target")
      return askDelete(token, context, request, outcome.item);
    if (!request.manual) {
      const { request_id, signature } = request;
      await call(token, "finish", { request_id, signature });
    }
    const { message } = outcome;
    if (outcome.kind === "refuse") return { decision: "refuser", message };
    if (outcome.kind === "ask") {
      const { index, wants, yes } = outcome;
      if (wants)
        context.question = { ...draft, index, wants, yes, until: until() };
      return { decision: "preciser", message };
    }
    const { index, items } = outcome;
    context.choice = { ...draft, index, items, until: until() };
    return {
      decision: "preciser",
      message,
      choices: items.map((item) => ({
        id: item.id,
        title: titleOf(item),
        detail: detailOf(item),
      })),
    };
  }

  async function propose(
    context: Context,
    text: string,
    model: Model,
    today: string,
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), planningLimit);
    context.planning = controller;
    try {
      return await planner({
        model,
        text,
        today,
        last: context.recent,
        signal: controller.signal,
      });
    } catch {
      throw { status: controller.signal.aborted ? 504 : 503 };
    } finally {
      clearTimeout(timer);
      context.planning = undefined;
    }
  }

  async function command(
    token: string,
    context: Context,
    body: unknown,
  ): Promise<Reply> {
    const parsed = localCommand.safeParse(body);
    if (!parsed.success) throw { status: 400 };
    const { request_id, mode, model, text } = parsed.data;
    if (mode !== "local") throw { status: 403 };
    if (context.busy) throw { status: 409 };
    context.busy = true;
    try {
      const signature = hash([mode, model, text]);
      const at = clock();
      const direct = { request_id, signature, manual: true };
      return (
        (await reply(token, context, direct, text, at)) ??
        (await understand(token, context, direct, text, at, model))
      );
    } finally {
      context.busy = false;
    }
  }

  /** Tout ce qui se règle sans le modèle. Rien n'est renvoyé si la phrase est nouvelle. */
  async function reply(
    token: string,
    context: Context,
    request: Request,
    text: string,
    at: Date,
  ): Promise<Reply | undefined> {
    const { date: today } = inToronto(at);
    const polite = courtesy(text, at);
    if (polite) return { decision: "executer", message: polite };
    const { approval, choice, question } = context;
    const waiting = approval ?? choice ?? question;
    if (undoes(text) || leaves(text)) {
      if (waiting) return cancel(token, context);
      // « Laisse tomber » n'efface jamais une écriture déjà faite.
      if (leaves(text))
        return { decision: "refuser", message: "D'accord, rien ne change." };
      if (context.undo) return revert(token, context, request);
      return { decision: "preciser", message: "Il n'y a rien à annuler." };
    }
    if (approval && agrees(text)) {
      const title = titleOf(approval.item);
      return {
        decision: "confirmer",
        message: `Une suppression se confirme avec le bouton. Supprimer « ${title} » ?`,
        confirmation: { token: approval.token, title },
      };
    }
    const chosen = choice && pick(choice.items, text, today);
    if (chosen)
      return choose(token, context, {
        request_id: request.request_id,
        id: chosen.id,
      });

    if (question) {
      const { index, wants, yes, until: _, ...draft } = question;
      const given =
        yes && agrees(text) ? { value: yes } : follows(text, today, wants);
      const value = typeof given === "object" ? given.value : text;
      const plan =
        given === "name" ? complete(draft, index, text) : given && draft.plan;
      if (plan) {
        forget(context);
        const answers = {
          ...draft.answers,
          [index]: [...(draft.answers[index] ?? []), value],
        };
        const whole = `${draft.text.replace(/[\s.!?]+$/, "")} ${value}`;
        const next = { ...draft, plan, text: whole, answers };
        return conclude(token, context, request, next);
      }
    }

    const { asked, recent } = context;
    const followed = again(asked, text, today);
    const plan =
      shopping(text) ??
      followed ??
      amend(recent, text, today, asked !== undefined);
    if (!plan) return;
    forget(context);
    const draft = draftOf(plan, text, at);
    return conclude(
      token,
      context,
      request,
      draft,
      followed === plan ? asked : undefined,
    );
  }

  async function understand(
    token: string,
    context: Context,
    { request_id, signature }: Request,
    spoken: string,
    at: Date,
    model: Model,
  ): Promise<Reply> {
    const text = everyday(spoken);
    const request = { request_id, signature };
    const reserved = await call(token, "reserve", request);
    if (reserved.status === "completed")
      return {
        decision: "executer",
        message: "Commande déjà traitée. Vérifie la liste.",
        target: reserved.target,
      };
    if (reserved.status !== "reserved") throw { status: 409 };

    const started = performance.now();
    const measured = (reply: Reply): Reply => ({
      ...reply,
      model,
      duration_ms: Math.round(performance.now() - started),
    });
    try {
      const { date: today } = inToronto(at);
      const proposal = await propose(context, text, model, today);
      forget(context);
      const checked = planSchema.safeParse(proposal);
      if (checked.success)
        return measured(
          await conclude(
            token,
            context,
            { ...request, manual: false },
            draftOf(checked.data, text, at),
          ),
        );
      const actions = (proposal as { actions?: unknown } | null)?.actions;
      if (Array.isArray(actions) && actions.length > 3) {
        await call(token, "finish", request);
        return measured({
          decision: "preciser",
          message:
            "Je fais trois actions au plus à la fois. Sépare ta demande en deux. Aucune modification.",
        });
      }
      // Une proposition inutilisable n'empêche pas de lire ce que disent les mots.
      return measured(
        await conclude(
          token,
          context,
          { ...request, manual: false },
          draftOf({ decision: "preciser" }, text, at),
        ),
      );
    } catch (error) {
      // Une panne ne laisse pas la demande « en cours » : elle pourra être refaite.
      await call(token, "cancel", request).catch(() => undefined);
      throw error;
    }
  }

  async function choose(
    token: string,
    context: Context,
    body: unknown,
  ): Promise<Reply> {
    const parsed = choiceRequest.safeParse(body);
    if (!parsed.success) throw { status: 400 };
    const { request_id, id } = parsed.data;
    const { choice } = context;
    if (!choice?.items.some((item) => item.id === id)) throw { status: 409 };
    forget(context);
    const { index, items: _, until: __, ...draft } = choice;
    // Le choix vient d'un bouton. Il n'appelle pas le modèle et n'entame pas sa limite.
    const request = {
      request_id,
      signature: hash([draft.plan, index, id]),
      manual: true,
    };
    return conclude(token, context, request, {
      ...draft,
      fixed: { ...draft.fixed, [index]: id },
    });
  }

  /** L'état actuel d'une ligne, même ancienne, pour la confirmer ou pouvoir l'annuler. */
  async function locate(token: string, kind: Kind, id: string) {
    if (!gateway.item) throw { status: 503 };
    const value = await gateway.item(token, kind, id);
    return value == null ? undefined : itemSchema.parse({ kind, ...value });
  }

  async function manual(
    token: string,
    context: Context,
    body: unknown,
  ): Promise<Reply> {
    const parsed = manualRequest.safeParse(body);
    if (!parsed.success) throw { status: 400 };
    const { request_id, action } = parsed.data;
    const request = { request_id, signature: hash(action), manual: true };
    forget(context);
    const { date: today } = inToronto(clock());
    const space = await readSpace(token);
    const { theme } = space.profile;
    const before =
      "id" in action
        ? await locate(token, kindOf(action), action.id)
        : undefined;
    if (action.name.startsWith("delete_")) {
      if (
        !before ||
        !("version" in action) ||
        before.version !== action.version
      )
        throw { status: 409 };
      return askDelete(token, context, request, before);
    }
    try {
      const { ready, message, view } = await written(
        token,
        action,
        before,
        today,
      );
      return await apply(
        token,
        context,
        request,
        { writes: [{ action: ready, before }], steps: [message], view },
        theme,
      );
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
      return { decision: "preciser", message: error.message };
    }
  }

  /** Phrase et forme finale d'une action du formulaire. */
  async function written(
    token: string,
    action: Manual,
    before: Item | undefined,
    today: string,
  ): Promise<{ ready: Action; message: string; view?: Span }> {
    const old = before ? titleOf(before) : "";
    switch (action.name) {
      case "create_event":
      case "update_event": {
        const { date, start, end, title, ...target } = action;
        const { from, until } = bounds(date, start, end);
        const near = await readPeriod(
          token,
          shiftDay(date, -2),
          shiftDay(date, 3),
        );
        const { starts_at, ends_at } = place(
          near.events,
          title,
          from,
          until,
          before?.id,
        );
        const verb = action.name === "create_event" ? "ajouté" : "enregistré";
        return {
          ready: { ...target, title, starts_at, ends_at },
          message:
            `Rendez-vous « ${title} » ${verb} ${wording.nameDay(date, today)}, ` +
            `de ${wording.slot({ starts_at, ends_at })}.`,
          view: { of: "events", from: date, until: shiftDay(date, 1) },
        };
      }
      case "create_task":
        return {
          ready: action,
          message:
            `Tâche « ${action.title} » ajoutée` +
            (action.due_date
              ? ` pour le ${wording.longDate(action.due_date)}.`
              : "."),
        };
      case "update_task":
        return { ready: action, message: wording.taskChanges(action, old) };
      case "create_note":
      case "update_note":
        return {
          ready: action,
          message: `Note « ${action.title ?? old} » enregistrée.`,
        };
      case "add_expense":
      case "update_expense": {
        const day = action.spent_on;
        const cents = action.amount_cents;
        return {
          ready: action,
          message:
            `Dépense « ${action.label ?? old} »` +
            (cents ? ` de ${wording.money(cents)}` : "") +
            " enregistrée.",
          view: day
            ? { of: "expenses", from: day, until: shiftDay(day, 1) }
            : undefined,
        };
      }
      case "set_theme":
        return { ready: action, message: wording.theme(action.theme) };
      default:
        throw { status: 400 };
    }
  }

  async function confirm(
    token: string,
    context: Context,
    body: unknown,
  ): Promise<Reply> {
    const parsed = confirmRequest.safeParse(body);
    if (!parsed.success) throw { status: 400 };
    const { approval } = context;
    if (!approval || approval.token !== parsed.data.token)
      throw { status: 409 };
    if (!parsed.data.accept) return cancel(token, context);
    forget(context);
    const { item, token: confirmation_id, ...request } = approval;
    const { kind, id, version } = item;
    const action = { name: "delete_" + kind, id, version };
    const gone = kind === "event" ? "supprimé" : "supprimée";
    const message = `« ${titleOf(item)} » est ${gone}.`;
    return apply(
      token,
      context,
      request,
      { writes: [{ action, before: item }], steps: [message] },
      "system",
      { confirmation_id },
    );
  }

  return {
    close,
    async handle(token, _user, path, body) {
      if (path.startsWith("commands/")) {
        const id = identifier.safeParse(path.slice("commands/".length));
        if (!id.success) throw { status: 400 };
        const result = await call(token, "status", { request_id: id.data });
        return commandStatus.parse({ ...result, request_id: id.data });
      }
      // Une fiche refusée reprend sur la version actuelle, sans perdre la saisie.
      if (path.startsWith("items/")) {
        const [, kind, id] = path.split("/");
        const asked = itemRequest.safeParse({ kind, id });
        if (!asked.success) throw { status: 400 };
        const item = await locate(token, asked.data.kind, asked.data.id);
        if (!item) throw { status: 404 };
        return itemSchema.parse(item);
      }
      if (path.startsWith("period/")) {
        const [, from, until] = path.split("/");
        const days = (Date.parse(until) - Date.parse(from)) / 86_400_000;
        // « 2026-02-31 » a la bonne forme, mais aucun calendrier ne la connaît.
        const real = [from, until].every(
          (date) => civil.safeParse(date).success,
        );
        if (!real || !(days > 0 && days <= periodLimit)) throw { status: 400 };
        return readPeriod(token, from, until);
      }
      const context = contextOf(token);
      switch (path) {
        case "commands":
          return command(token, context, body);
        case "records":
          return manual(token, context, body);
        case "choices":
          return choose(token, context, body);
        case "confirmations":
          return confirm(token, context, body);
        case "undo": {
          const parsed = undoRequest.safeParse(body);
          if (!parsed.success) throw { status: 400 };
          const { request_id, token: asked } = parsed.data;
          if (context.undo?.token !== asked) throw { status: 409 };
          const signature = hash(asked);
          return revert(token, context, {
            request_id,
            signature,
            manual: true,
          });
        }
        case "model": {
          const parsed = modelRequest.safeParse(body);
          if (!parsed.success) throw { status: 400 };
          const signal = AbortSignal.timeout(loadingLimit);
          const turn = loading
            .catch(() => undefined)
            .then(() => planner.prepare?.(parsed.data.model, signal));
          loading = turn;
          try {
            await turn;
          } catch {
            throw { status: signal.aborted ? 504 : 503 };
          }
          return { ready: true };
        }
        case "context":
          if (!resetRequest.safeParse(body).success) throw { status: 400 };
          close(token);
          return { reset: true };
        default:
          throw { status: 404 };
      }
    },
  };
}

const kindOf = (action: Manual) => action.name.split("_")[1] as Kind;
