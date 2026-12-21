import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { accessMode, getSpace, logout, type Space } from "@/auth/client";
import { forget, keepFor } from "./keep";

type State =
  | { view: "checking" | "unavailable" | "signing-out" | "retry-logout" }
  | { view: "login"; message?: string }
  | { view: "space"; space: Space };

// Un indicateur partagé, jamais de données personnelles ni de jeton de session.
const signOutKey = "nova-signing-out";
function signOutPending() {
  if (accessMode !== "private") return false;
  try {
    return localStorage.getItem(signOutKey) === "pending";
  } catch {
    return false;
  }
}

export function useSession() {
  const [state, setState] = useState<State>({ view: "checking" });
  const epoch = useRef(0);
  const invalidate = useCallback(() => ++epoch.current, []);
  const channel = useRef<BroadcastChannel | null>(null);
  const blocking = useRef(false);

  const check = useCallback(async () => {
    if (accessMode === "disabled" || document.hidden || blocking.current) return;
    const id = invalidate();
    if (signOutPending()) {
      setState({ view: "retry-logout" });
      return;
    }
    try {
      const space = await getSpace();
      if (id !== epoch.current || document.hidden) return;
      if (space) keepFor(space.profile.user_id);
      setState((previous) => {
        if (space) return { view: "space", space };
        return {
          view: "login",
          message: previous.view === "space" ? "Ta session a expiré." : undefined,
        };
      });
    } catch {
      // Une relecture manquée ne ferme pas l'espace : la suivante remettra tout à jour.
      if (id === epoch.current)
        setState((previous) => (previous.view === "space" ? previous : { view: "unavailable" }));
    }
  }, [invalidate]);

  useEffect(() => {
    if (accessMode === "disabled") return;
    function reset(next: State) {
      invalidate();
      // Retirer les données du DOM avant la mise en cache de l'historique.
      flushSync(() => setState(next));
    }
    function pageHide() {
      if (!blocking.current) reset({ view: "checking" });
    }
    function pageShow(event: PageTransitionEvent) {
      if (event.persisted) void check();
    }
    function visibility() {
      if (!document.hidden) {
        void check();
        return;
      }
      invalidate();
      flushSync(() =>
        setState((current) => (current.view === "space" ? { view: "checking" } : current)),
      );
    }
    function receive(signal: unknown) {
      if (signal === "pending" || signal === "signed-out") forget();
      if (signal === "pending") reset({ view: "retry-logout" });
      if (signal === "signed-out") reset({ view: "login", message: "Session fermée." });
    }
    function storage(event: StorageEvent) {
      if (event.key === signOutKey) receive(event.newValue ?? "signed-out");
    }
    if (accessMode === "private" && typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(signOutKey);
      channel.current.onmessage = (event) => receive(event.data);
    }
    if (accessMode === "private") window.addEventListener("storage", storage);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("pageshow", pageShow);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", check);
    const initial = window.setTimeout(check, 0);
    return () => {
      window.clearTimeout(initial);
      invalidate();
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", pageShow);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", check);
    };
  }, [check, invalidate]);

  useEffect(() => {
    if (state.view !== "space") return;
    const clock = window.setInterval(check, 60_000);
    return () => window.clearInterval(clock);
  }, [check, state.view]);

  function notify(value: "pending" | "signed-out") {
    // La démo utilise un jeton propre à chaque onglet, sans cookie partagé.
    if (accessMode !== "private") return;
    channel.current?.postMessage(value);
    try {
      if (value === "pending") localStorage.setItem(signOutKey, value);
      else localStorage.removeItem(signOutKey);
    } catch {
      /* Le canal interonglets reste disponible en navigation privée. */
    }
  }

  async function signOut() {
    invalidate();
    blocking.current = true;
    forget();
    flushSync(() => setState({ view: "signing-out" }));
    notify("pending");
    try {
      await logout();
      notify("signed-out");
      setState({ view: "login", message: "Session fermée." });
    } catch {
      setState({ view: "retry-logout" });
    } finally {
      blocking.current = false;
    }
  }

  const signIn = useCallback(
    async (request: () => Promise<Space>) => {
      const id = invalidate();
      const space = await request();
      if (id !== epoch.current || document.hidden || signOutPending()) return;
      keepFor(space.profile.user_id);
      setState({ view: "space", space });
    },
    [invalidate],
  );

  return { state, check, signIn, signOut };
}
