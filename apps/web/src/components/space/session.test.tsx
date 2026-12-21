// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import SpacePage from "@/app/espace/page";

const space = {
  profile: { user_id: "id-a", is_demo: false, theme: "light" },
  notes: [{ id: "note-a", title: "Marqueur privé", body: "<code>un texte</code>", version: 1 }],
  tasks: [],
  events: [],
  expenses: [],
  day: { date: "2027-04-08", total_cents: 0 },
};
const client = vi.hoisted(() => ({
  accessMode: "private",
  prepareModel: vi.fn(),
  getSpace: vi.fn(),
  login: vi.fn(),
  captchaKey: "",
  startDemo: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("@/auth/client", () => client);
vi.mock("@/components/threads", () => ({ Threads: () => null }));
vi.mock("next/link", () => ({
  default: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

beforeEach(() => {
  client.accessMode = "private";
  client.captchaKey = "";
  client.getSpace.mockResolvedValue(null);
  client.prepareModel.mockResolvedValue(undefined);
  localStorage.clear();
  window.history.replaceState(null, "", "/espace/?vue=notes");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("État de l'espace", () => {
  it("ne contacte aucun service en mode désactivé", async () => {
    client.accessMode = "disabled";
    render(<SpacePage />);
    expect(screen.getByText("Espace indisponible")).toBeTruthy();
    expect(client.getSpace).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Mot de passe")).toBeNull();
  });

  it("retire le texte dès pagehide et vérifie la session avant de reprendre", async () => {
    client.getSpace.mockResolvedValueOnce(space);
    render(<SpacePage />);
    await screen.findByText("Marqueur privé");
    expect(screen.getByText("<code>un texte</code>")).toBeTruthy();
    expect(document.querySelector("code")).toBeNull();
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expect(screen.queryByText("Marqueur privé")).toBeNull();
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await screen.findByLabelText("Courriel");
    expect(screen.queryByText("Marqueur privé")).toBeNull();
  });

  it("une note en cours de saisie revient avec l'onglet et s'efface à la déconnexion", async () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    vi.stubGlobal("scrollTo", () => {});
    const hidden = vi.spyOn(document, "hidden", "get");
    const turn = async (value: boolean) => {
      hidden.mockReturnValue(value);
      await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    };
    client.getSpace.mockResolvedValue(space);
    render(<SpacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Nouvelle note" }));
    fireEvent.change(screen.getByLabelText("Texte"), { target: { value: "Phrase à moitié" } });
    await turn(true);
    expect(document.body.textContent).not.toContain("Marqueur privé");
    expect(screen.queryByLabelText("Texte")).toBeNull();
    await turn(false);
    expect(await screen.findByLabelText("Texte")).toHaveProperty("value", "Phrase à moitié");
    client.logout.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    await screen.findByText("Session fermée.");
    await turn(true);
    await turn(false);
    await screen.findByText("Marqueur privé");
    expect(screen.queryByLabelText("Texte")).toBeNull();
  });

  it("ignore la réponse de lecture arrivée après déconnexion dans un autre onglet", async () => {
    let resolve!: (value: typeof space) => void;
    client.getSpace.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<SpacePage />);
    await waitFor(() => expect(client.getSpace).toHaveBeenCalledOnce());
    fireEvent(window, new StorageEvent("storage", { key: "nova-signing-out", newValue: null }));
    await act(async () => resolve(space));
    expect(screen.getByLabelText("Courriel")).toBeTruthy();
    expect(screen.queryByText("Marqueur privé")).toBeNull();
  });

  it("garde les données masquées après un échec de déconnexion, même si la page est réouverte", async () => {
    client.getSpace.mockResolvedValue(space);
    client.logout.mockRejectedValueOnce(new Error("Échec simulé")).mockResolvedValueOnce(undefined);
    const first = render(<SpacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Se déconnecter" }));
    expect(screen.queryByText("Marqueur privé")).toBeNull();
    await screen.findByText("Réessayer la déconnexion");
    first.unmount();
    render(<SpacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer la déconnexion" }));
    await screen.findByText("Session fermée.");
    expect(client.getSpace).toHaveBeenCalledOnce();
    expect(client.logout).toHaveBeenCalledTimes(2);
  });
});

describe("Démo publique", () => {
  it("refuse la session sans clé de vérification", async () => {
    client.accessMode = "public";
    render(<SpacePage />);
    await screen.findByText(/vérification de sécurité est indisponible/);
    expect(screen.queryByRole("button", { name: "Démarrer la démo" })).toBeNull();
    expect(client.startDemo).not.toHaveBeenCalled();
  });
  it("n'affiche le défi qu'après un geste et retire le widget après succès", async () => {
    client.accessMode = "public";
    client.captchaKey = "site-test";
    client.startDemo.mockResolvedValue({
      ...space,
      profile: { ...space.profile, is_demo: true },
      notes: [],
    });
    let accept!: (token: string) => void;
    const widget = {
      render: vi.fn((_: HTMLElement, options: { callback: (token: string) => void }) => {
        accept = options.callback;
        return "test";
      }),
      remove: vi.fn(),
    };
    vi.stubGlobal("turnstile", widget);
    render(<SpacePage />);
    const start = await screen.findByRole("button", { name: "Démarrer la démo" });
    expect(widget.render).not.toHaveBeenCalled();
    fireEvent.click(start);
    expect(widget.render).toHaveBeenCalledOnce();
    expect(client.startDemo).not.toHaveBeenCalled();
    await act(async () => accept("jeton-fictif"));
    expect(client.startDemo).toHaveBeenCalledWith("jeton-fictif");
    expect(widget.remove).toHaveBeenCalledWith("test");
    expect(screen.getByText("Démo temporaire")).toBeTruthy();
  });
});
