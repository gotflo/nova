import { describe, expect, it } from "vitest";
import { command } from "@nova/contracts";
import { previewCommand } from "./commands";

describe("Aperçu fr-CA", () => {
  it.each([
    ["Nova, ouvre les dépenses.", "expenses"],
    ["OK Nova, montre-moi mes notes", "notes"],
    ["Ouvre l\u2019agenda", "events"],
    ["Va dans mes tâches", "tasks"],
  ])("reconnaît %s", (phrase, key) => {
    expect(previewCommand(phrase)?.target).toBe(key);
  });
  it.each(["12 dollars et 50 sous.", "Douze dollars et cinquante sous", "Ajoute 12,50 $ pour le taxi"])(
    "repère le montant de contrôle dans %s",
    (phrase) => {
      expect(previewCommand(phrase)?.feedback).toContain("12,50 $ CA");
    },
  );
  it.each(["Demain à 18h.", "Demain à dix-huit heures", "demain à 18 h 00"])("repère %s", (phrase) => {
    expect(previewCommand(phrase)?.feedback).toContain("18 h");
  });
  it("ne déduit pas l'heure ni le montant hors du jeu d'exemples", () => {
    expect(previewCommand("demain à 18 h 30")?.feedback).not.toContain("Horaire");
    expect(previewCommand("demain à 12:50")?.feedback).not.toContain("Montant");
    expect(previewCommand("Ne pas ouvrir mes notes")?.target).toBeUndefined();
    expect(previewCommand("   ")).toBeUndefined();
    expect(previewCommand("x".repeat(2001))).toBeUndefined();
  });
  it("le contrat partagé refuse les propriétés supplémentaires, le son et le contenu vide", () => {
    const input = { request_id: "55555555-5555-4555-8555-555555555555", mode: "local", text: "Tâches" };
    expect(command.safeParse(input).success).toBe(true);
    for (const extra of [{ audio: "voix" }, { owner_id: "a" }, { text: " " }, { mode: "unknown" }]) {
      expect(command.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });
});
