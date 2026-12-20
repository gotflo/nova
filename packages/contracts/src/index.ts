import { z } from "zod";

/** Le navigateur ne transmettra que du texte. Les droits relèvent des API. */
export const engine = z.enum(["local", "open_source", "cloud"]);
export const commandText = z.string().trim().min(1).max(2000);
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
// Liste blanche des champs pouvant être envoyés au navigateur.
export const spaceSchema = z.object({
  profile: z.object({
    user_id: identifier,
    is_demo: z.boolean(),
    theme: z.enum(["light", "dark", "system"]),
  }),
  tasks: z.array(
    z.object({
      id: identifier,
      title: z.string(),
      status: z.enum(["pending", "done"]),
      version: z.number().int(),
    }),
  ),
  notes: z.array(
    z.object({
      id: identifier,
      title: z.string(),
      body: z.string(),
      version: z.number().int(),
    }),
  ),
});
export type Space = z.infer<typeof spaceSchema>;
export const navigation = z.object({
  request_id: identifier,
  status: z.literal("completed"),
  target: section,
  replayed: z.boolean().optional(),
});

/** Exemples fermés pour tester la chaîne de validation avant les futures connexions IA. */
export function sampleTarget(text: string): Section | undefined {
  switch (text.toLocaleLowerCase("fr-CA").replace(/[.!?]$/, "")) {
    case "ouvre mes notes":
      return "notes";
    case "ouvre mes tâches":
      return "tasks";
    case "ouvre les dépenses":
      return "expenses";
    case "ouvre mon agenda":
      return "events";
    case "ouvre l’accueil":
      return "today";
  }
}
