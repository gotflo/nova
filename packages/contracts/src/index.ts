import { z } from "zod";

/** Le navigateur ne transmettra que du texte. Les droits relèvent des API. */
export const engine = z.enum(["local", "open_source", "cloud"]);
// PostgreSQL refuse le caractère nul et les demi-caractères : mieux vaut le dire ici.
const writable = (text: string) => !/[\0\p{Cs}]/u.test(text);
export const commandText = z.string().trim().min(1).max(2000).refine(writable);
export const command = z.strictObject({
  request_id: z.uuid(),
  mode: engine,
  text: commandText,
});
export type Command = z.infer<typeof command>;

export const section = z.enum([
  "today",
  "tasks",
  "events",
  "notes",
  "expenses",
]);
export type Section = z.infer<typeof section>;

export const credentials = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(512),
});
export const demoChallenge = z.strictObject({
  captchaToken: z.string().trim().min(1).max(2048),
});
export const previewRequest = command.extend({
  consent: z.boolean().optional(),
});
export const identifier = z.uuid();
const priority = z.enum(["normal", "high", "low"]);
const state = z.enum(["pending", "done"]);
const due = z.iso.date().nullable();
/** Une date de formulaire : « 0226 » pour « 2026 » est une faute de frappe. */
export const civil = z.iso
  .date()
  .refine((date) => date >= "2000-01-01" && date <= "2100-12-31");
const instant = z.iso.datetime({ offset: true });
export const kind = z.enum(["task", "note", "expense", "event"]);
export type Kind = z.infer<typeof kind>;

// Liste blanche des champs pouvant être envoyés au navigateur.
const taskRow = z.object({
  id: identifier,
  title: z.string(),
  priority,
  due_date: due,
  status: state,
  version: z.int(),
});
const noteRow = z.object({
  id: identifier,
  title: z.string(),
  body: z.string(),
  version: z.int(),
});
const eventRow = z.object({
  id: identifier,
  title: z.string(),
  starts_at: instant,
  ends_at: instant,
  version: z.int(),
});
const expenseRow = z.object({
  id: identifier,
  label: z.string(),
  amount_cents: z.int().positive(),
  spent_on: z.iso.date(),
  category: z.string(),
  version: z.int(),
});
/** Une seule ligne, avec sa version actuelle. */
export const itemSchema = z.discriminatedUnion("kind", [
  taskRow.extend({ kind: z.literal("task") }),
  noteRow.extend({ kind: z.literal("note") }),
  eventRow.extend({ kind: z.literal("event") }),
  expenseRow.extend({ kind: z.literal("expense") }),
]);
export type Item = z.infer<typeof itemSchema>;
export const itemRequest = z.strictObject({ kind, id: identifier });
export const spaceSchema = z.object({
  profile: z.object({
    user_id: identifier,
    is_demo: z.boolean(),
    theme: z.enum(["light", "dark", "system"]),
  }),
  tasks: z.array(taskRow),
  notes: z.array(noteRow),
  events: z.array(eventRow),
  expenses: z.array(expenseRow),
  day: z.object({ date: z.iso.date(), total_cents: z.int().nonnegative() }),
});
export type Space = z.infer<typeof spaceSchema>;

/** Agenda et dépenses d'une période, borne de fin exclue. Total calculé par la base. */
export const periodSchema = z.object({
  from: z.iso.date(),
  until: z.iso.date(),
  events: z.array(eventRow),
  expenses: z.array(expenseRow),
  total_cents: z.int().nonnegative(),
});
export type Period = z.infer<typeof periodSchema>;
export const periodLimit = 800;

export const localModel = z.enum(["qwen3.5:4b", "qwen3.5:9b"]);
export type Model = z.infer<typeof localModel>;
export const localCommand = command.extend({
  model: localModel.default("qwen3.5:4b"),
});

const title = z.string().trim().min(1).max(300).refine(writable);
const body = z.string().max(20000).refine(writable);
const category = z.string().trim().min(1).max(100).refine(writable);
const cents = z.int().positive().max(999_999_999);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const target = { id: identifier, version: z.int().positive() };

const createTask = z.strictObject({
  name: z.literal("create_task"),
  title,
  due_date: civil.nullable().optional(),
  priority: priority.optional(),
});
const taskChanges = {
  title: title.optional(),
  due_date: civil.nullable().optional(),
  priority: priority.optional(),
  status: state.optional(),
};
const noteChanges = { title: title.optional(), body: body.optional() };
const expenseChanges = {
  label: title.optional(),
  amount_cents: cents.optional(),
  spent_on: civil.optional(),
  category: category.optional(),
};
const setTheme = z.strictObject({
  name: z.literal("set_theme"),
  theme: z.enum(["dark", "light"]),
});
const changed = (fields: object) => (action: object) =>
  Object.keys(fields).some((field) => field in action);

// Les heures restent locales : seul le serveur connaît les changements d'heure de Toronto.
const slot = { date: civil, start: time, end: time };
export const manualAction = z.discriminatedUnion("name", [
  createTask,
  z
    .strictObject({ name: z.literal("update_task"), ...target, ...taskChanges })
    .refine(changed(taskChanges)),
  z.strictObject({ name: z.literal("delete_task"), ...target }),
  z.strictObject({ name: z.literal("create_note"), title, body }),
  z
    .strictObject({ name: z.literal("update_note"), ...target, ...noteChanges })
    .refine(changed(noteChanges)),
  z.strictObject({ name: z.literal("delete_note"), ...target }),
  z.strictObject({
    name: z.literal("add_expense"),
    label: title,
    amount_cents: cents,
    spent_on: civil,
    category,
  }),
  z
    .strictObject({
      name: z.literal("update_expense"),
      ...target,
      ...expenseChanges,
    })
    .refine(changed(expenseChanges)),
  z.strictObject({ name: z.literal("delete_expense"), ...target }),
  z.strictObject({ name: z.literal("create_event"), title, ...slot }),
  z.strictObject({
    name: z.literal("update_event"),
    ...target,
    title,
    ...slot,
  }),
  z.strictObject({ name: z.literal("delete_event"), ...target }),
  setTheme,
]);
export type Manual = z.infer<typeof manualAction>;
export const manualRequest = z.strictObject({
  request_id: identifier,
  action: manualAction,
});
export const confirmRequest = z.strictObject({
  token: identifier,
  accept: z.boolean(),
});
export const choiceRequest = z.strictObject({
  request_id: identifier,
  id: identifier,
});
export const undoRequest = z.strictObject({
  request_id: identifier,
  token: identifier,
});
export const resetRequest = z.strictObject({});
export const modelRequest = z.strictObject({ model: localModel });

// Les références restent des noms. Seul le serveur privé résout les identifiants,
// les versions, les dates et les montants, à partir des mots vraiment prononcés.
const hint = z.string().max(60).optional();
const when = { date: hint };
const hours = { ...when, start: hint, end: hint };
const dollars = z.number().optional();
const intent = z.discriminatedUnion("name", [
  createTask.extend({ due_date: hint }),
  setTheme,
  z
    .strictObject({
      name: z.literal("update_task"),
      reference: title,
      ...taskChanges,
      due_date: hint.nullable(),
    })
    .refine(changed(taskChanges)),
  z.strictObject({
    name: z.literal("create_note"),
    title: title.optional(),
    body: z.string().max(2000).optional(),
  }),
  z.strictObject({
    name: z.literal("update_note"),
    reference: title,
    title: title.optional(),
    body: z.string().max(2000).optional(),
    append: z.string().max(2000).optional(),
  }),
  z.strictObject({ name: z.literal("find_notes"), query: title }),
  z.strictObject({
    name: z.literal("add_expense"),
    label: title.optional(),
    amount: dollars,
    category: category.optional(),
    ...when,
  }),
  z.strictObject({
    name: z.literal("update_expense"),
    reference: title,
    label: title.optional(),
    amount: dollars,
    category: category.optional(),
    ...when,
  }),
  z.strictObject({ name: z.literal("sum_expenses") }),
  z.strictObject({
    name: z.literal("create_event"),
    title: title.optional(),
    ...hours,
  }),
  z.strictObject({
    name: z.literal("move_event"),
    reference: title,
    ...hours,
  }),
  z.strictObject({ name: z.literal("list_events") }),
  z.strictObject({ name: z.literal("list_tasks") }),
  z.strictObject({ name: z.literal("get_day") }),
  z.strictObject({ name: z.literal("navigate"), target: section }),
]);
export const planSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    decision: z.literal("executer"),
    actions: z.array(intent).min(1).max(3),
  }),
  z.strictObject({
    decision: z.literal("confirmer"),
    reference: title,
    kind: kind.default("task"),
  }),
  z.strictObject({ decision: z.literal("preciser") }),
  z.strictObject({ decision: z.literal("refuser") }),
]);
export type Intent = z.infer<typeof intent>;
export type Plan = z.infer<typeof planSchema>;

const outcome = z.enum(["pending", "completed", "cancelled"]);
export const commandStatus = z.object({
  status: outcome,
  request_id: identifier,
  target: section.optional(),
});
export const localResult = z.object({
  status: z.enum([
    ...outcome.options,
    "reserved",
    "not_found",
    "rate_limited",
    "invalid",
    "unauthorized",
    "conflict",
    "overlap",
  ]),
  target: section.optional(),
  task_id: identifier.optional(),
  items: z
    .array(z.object({ name: z.string(), kind, id: identifier }))
    .optional(),
  replayed: z.boolean().optional(),
});
export const replySchema = z.object({
  decision: z.enum(["executer", "refuser", "preciser", "confirmer"]),
  message: z.string(),
  target: section.optional(),
  confirmation: z.object({ token: identifier, title }).optional(),
  choices: z
    .array(z.object({ id: identifier, title, detail: z.string() }))
    .optional(),
  undo: identifier.optional(),
  period: z
    .object({
      of: z.enum(["tasks", "events", "expenses"]),
      from: z.iso.date(),
      until: z.iso.date(),
    })
    .optional(),
  search: z.string().optional(),
  duration_ms: z.int().nonnegative().optional(),
  model: localModel.optional(),
});
export type Reply = z.infer<typeof replySchema>;
export const navigation = z.object({
  request_id: identifier,
  status: z.literal("completed"),
  target: section,
  replayed: z.boolean().optional(),
});

/** Exemples fermés pour tester la chaîne de validation avant les futures connexions IA. */
export function sampleTarget(text: string): Section | undefined {
  switch (
    text
      .toLocaleLowerCase("fr-CA")
      .replace(/\u2019/g, "'")
      .replace(/[.!?]$/, "")
  ) {
    case "ouvre mes notes":
      return "notes";
    case "ouvre mes tâches":
      return "tasks";
    case "ouvre les dépenses":
      return "expenses";
    case "ouvre mon agenda":
      return "events";
    case "ouvre l'accueil":
      return "today";
  }
}
