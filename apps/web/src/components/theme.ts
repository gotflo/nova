import { useSyncExternalStore } from "react";

const key = "nova-theme";
const listeners = new Set<() => void>();
// En navigation privée, le choix tient au moins jusqu'à la fermeture de la page.
let chosen: boolean | undefined;

const system = () => window.matchMedia?.("(prefers-color-scheme: dark)");
/** Le choix fait sur cet appareil, sinon le réglage du système. */
function prefersDark() {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return saved === "dark";
  } catch {
    /* Le stockage des préférences est facultatif. */
  }
  return chosen ?? system()?.matches ?? false;
}
function subscribe(listener: () => void) {
  const setting = system();
  listeners.add(listener);
  setting?.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    setting?.removeEventListener("change", listener);
  };
}
export const useDark = () => useSyncExternalStore(subscribe, prefersDark, () => false);

export function saveTheme(dark: boolean) {
  chosen = dark;
  try {
    localStorage.setItem(key, dark ? "dark" : "light");
  } catch {
    /* Le stockage des préférences est facultatif. */
  }
  listeners.forEach((listener) => listener());
}
