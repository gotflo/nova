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

export const section = z.enum(["today", "tasks", "events", "notes", "expenses"]);
export type Section = z.infer<typeof section>;
