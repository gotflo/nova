// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import SpacePage from "@/app/espace/page";
import { forget } from "./keep";

const note = { id: "note-a", title: "Chalet", body: "Clé chez Marc", version: 1 };
const space = {
  profile: { user_id: "compte-a", is_demo: false, theme: "light" },
  notes: [note],
  tasks: [],
  events: [],
  expenses: [],
  day: { date: "2026-12-20", total_cents: 0 },
};
const other = { ...space, profile: { ...space.profile, user_id: "compte-b" }, notes: [] };
const client = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(readonly status: number) {
      super("Refus " + status);
    }
  }
  return {
    ApiError,
    accessMode: "private",
    captchaKey: "",
    prepareModel: vi.fn(),
    resetContext: vi.fn(),
    getSpace: vi.fn(),
    getItem: vi.fn(),
    getPeriod: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    manual: vi.fn(),
    sendCommand: vi.fn(),
    choose: vi.fn(),
    confirm: vi.fn(),
    undo: vi.fn(),
  };
});
vi.mock("@/auth/client", () => client);
vi.mock("@/components/threads", () => ({ Threads: () => null }));
vi.mock("next/link", () => ({
  default: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

const done = (message = "C'est noté.") => ({ decision: "executer", message });
/** Une réponse du serveur, retenue jusqu'au moment voulu. */
function late<T>() {
  let give!: (value: T) => void;
  let fail!: (reason: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  return { promise, give, fail };
}
const hide = async (value: boolean) => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(value);
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
};
const press = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const body = () => screen.queryByLabelText<HTMLTextAreaElement>("Texte")?.value;

async function open(view = "notes") {
  window.history.replaceState(null, "", "/espace/?vue=" + view);
  render(<SpacePage />);
  await screen.findByRole("button", { name: "Se déconnecter" });
}
async function write(text: string, title = "Liste") {
  await press("Nouvelle note");
  type("Titre", title);
  type("Texte", text);
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.stubGlobal("scrollTo", () => {});
  client.getSpace.mockResolvedValue(space);
  client.getPeriod.mockImplementation(async (from: string, until: string) => ({
    from,
    until,
    events: [],
    expenses: [],
    total_cents: 0,
  }));
  client.prepareModel.mockResolvedValue(undefined);
  client.resetContext.mockResolvedValue(undefined);
  client.manual.mockResolvedValue(done());
});
afterEach(() => {
  cleanup();
  forget();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("la saisie d'une personne n'apparaît jamais chez la suivante", async () => {
  await open();
  await write("Secret de A");
  client.getSpace.mockResolvedValue(other);
  await hide(true);
  await hide(false);
  await screen.findByText("Aucune note");
  expect(screen.queryByLabelText("Texte")).toBeNull();
  expect(document.body.innerHTML).not.toContain("Secret de A");
});

it("une session expirée rend la saisie au même compte", async () => {
  await open();
  await write("Phrase à moitié");
  client.getSpace.mockResolvedValue(null);
  await hide(true);
  await hide(false);
  type("Courriel", "a@example.test");
  type("Mot de passe", "peu importe");
  client.login.mockResolvedValue(space);
  await press("Se connecter");
  expect(body()).toBe("Phrase à moitié");
});

it("une fiche enregistrée pendant que l'onglet est caché ne se rouvre pas", async () => {
  const answer = late<object>();
  client.manual.mockReturnValue(answer.promise);
  await open();
  await write("Pain");
  await press("Ajouter");
  await hide(true);
  await act(async () => answer.give(done()));
  await hide(false);
  await screen.findByText("Chalet");
  expect(screen.queryByLabelText("Texte")).toBeNull();
  expect(client.manual).toHaveBeenCalledOnce();
});

it("après une réponse perdue, le deuxième essai porte le même identifiant", async () => {
  client.manual.mockRejectedValueOnce(new Error("Réponse perdue."));
  await open();
  await write("Pain");
  await press("Ajouter");
  expect(screen.getByRole("alert").textContent).toBe("Réponse perdue.");
  expect(body()).toBe("Pain");
  await press("Ajouter");
  const [first, second] = client.manual.mock.calls;
  expect(second).toEqual(first);
  expect(first[1]).toMatch(/^[0-9a-f-]{36}$/);
  expect(screen.queryByLabelText("Texte")).toBeNull();
});

it("un refus change d'identifiant et garde la saisie", async () => {
  client.manual.mockResolvedValueOnce({ decision: "preciser", message: "Créneau pris." });
  await open();
  await write("Pain");
  await press("Ajouter");
  expect(screen.getByText("Créneau pris.")).toBeTruthy();
  await press("Ajouter");
  const [[, first], [, second]] = client.manual.mock.calls;
  expect(second).not.toBe(first);
});

it("la réponse d'une fiche ne ferme pas la suivante", async () => {
  const answer = late<object>();
  client.manual.mockReturnValueOnce(answer.promise);
  await open();
  await write("Première");
  await press("Ajouter");
  await press("Annuler");
  await write("Deuxième");
  await act(async () => answer.give(done()));
  expect(body()).toBe("Deuxième");
});

it("une lecture manquée garde l'espace, puis le réseau revenu le relit", async () => {
  await open();
  await act(
    async () =>
      void fireEvent.change(screen.getByLabelText("Écris ta demande"), { target: { value: "Ajoute" } }),
  );
  client.getSpace.mockRejectedValueOnce(new Error("503"));
  await act(async () => void window.dispatchEvent(new Event("online")));
  expect(screen.getByText("Chalet")).toBeTruthy();
  expect(screen.getByLabelText("Écris ta demande")).toHaveProperty("value", "Ajoute");
  client.getSpace.mockResolvedValue({ ...space, notes: [{ ...note, title: "Garage" }] });
  await act(async () => void window.dispatchEvent(new Event("online")));
  expect(screen.getByText("Garage")).toBeTruthy();
});

it("une note changée ailleurs : la saisie reprend sur la version actuelle", async () => {
  client.manual.mockRejectedValueOnce(new client.ApiError(409));
  client.getItem.mockResolvedValue({ kind: "note", ...note, body: "Autre texte", version: 4 });
  await open();
  await press("Modifier Chalet");
  type("Texte", "Clé chez Léa");
  await press("Enregistrer");
  expect(screen.getByText(/a changé ailleurs/)).toBeTruthy();
  expect(body()).toBe("Clé chez Léa");
  await press("Enregistrer");
  expect(client.manual.mock.calls[1][0]).toMatchObject({ version: 4, body: "Clé chez Léa" });
});

it("une note supprimée ailleurs peut être ajoutée de nouveau", async () => {
  client.manual.mockRejectedValueOnce(new client.ApiError(409));
  client.getItem.mockResolvedValue(undefined);
  await open();
  await press("Modifier Chalet");
  type("Texte", "Clé chez Léa");
  await press("Enregistrer");
  expect(screen.getByText(/a été supprimée/)).toBeTruthy();
  await press("Ajouter");
  expect(client.manual.mock.calls[1][0]).toMatchObject({ name: "create_note", title: "Chalet" });
});

it("une fiche fermée par erreur se reprend où elle en était", async () => {
  await open();
  await press("Nouvelle note");
  await press("Annuler");
  expect(screen.queryByRole("button", { name: "Reprendre ma saisie" })).toBeNull();
  await write("Une longue idée");
  await press("Fermer");
  await press("Reprendre ma saisie");
  expect(body()).toBe("Une longue idée");
});

it("une réponse tardive ne ramène pas en arrière", async () => {
  const answer = late<object>();
  client.sendCommand.mockReturnValue(answer.promise);
  await open("tasks");
  type("Écris ta demande", "Ouvre mes notes");
  await press("Envoyer la demande");
  await press("Dépenses");
  await act(async () => answer.give({ ...done("Voici tes notes."), target: "notes" }));
  expect(window.location.search).toBe("?vue=expenses");
  expect(screen.getByText("Voici tes notes.")).toBeTruthy();
});

it("la demande tapée et le modèle choisi reviennent avec l'onglet", async () => {
  await open();
  type("Écris ta demande", "Rappelle-moi de");
  await press("Réglages vocaux");
  await act(
    async () =>
      void fireEvent.change(screen.getByLabelText("Modèle local"), { target: { value: "qwen3.5:9b" } }),
  );
  expect(screen.getByText(/Modèle changé/)).toBeTruthy();
  await hide(true);
  await hide(false);
  await screen.findByText("Chalet");
  expect(screen.getByLabelText("Écris ta demande")).toHaveProperty("value", "Rappelle-moi de");
  expect(client.prepareModel).toHaveBeenLastCalledWith("qwen3.5:9b");
});

it("un choix à l'écran peut être abandonné", async () => {
  client.sendCommand.mockResolvedValueOnce({
    decision: "preciser",
    message: "De quelle note parles-tu ?",
    choices: [{ id: "note-a", title: "Chalet", detail: "" }],
  });
  client.sendCommand.mockResolvedValueOnce({
    decision: "refuser",
    message: "D'accord, rien ne change.",
  });
  await open();
  type("Écris ta demande", "Efface la note");
  await press("Envoyer la demande");
  await press("Annuler");
  expect(client.sendCommand).toHaveBeenLastCalledWith("Laisse tomber", "qwen3.5:4b");
  expect(screen.queryByRole("button", { name: "Annuler" })).toBeNull();
});

it("le thème de l'espace reste après la déconnexion", async () => {
  client.getSpace.mockResolvedValue({ ...space, profile: { ...space.profile, theme: "dark" } });
  client.logout.mockResolvedValue(undefined);
  await open();
  await press("Se déconnecter");
  expect(await screen.findByText("Session fermée.")).toBeTruthy();
  expect(document.querySelector(".app")?.getAttribute("data-theme")).toBe("dark");
});
