import { useCallback, useState, useSyncExternalStore } from "react";

// Quitter l'onglet retire les données de la page. Ce qui était en cours reste ici, en
// mémoire seulement, jusqu'au retour. Une réponse reçue entre-temps s'y range aussi.
const kept = new Map<string, unknown>();
const listeners = new Set<() => void>();
let owner: string | undefined;
// Une réponse tardive ne doit pas réapparaître chez la personne suivante.
let era = 0;

function announce() {
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export type Change<T> = T | ((current: T) => T);
export function useKept<T>(key: string, start: T) {
  const [initial] = useState(() => start);
  const [born] = useState(() => era);
  const read = useCallback(() => (kept.has(key) ? (kept.get(key) as T) : initial), [key, initial]);
  const value = useSyncExternalStore(subscribe, read, () => initial);
  const set = useCallback(
    (change: Change<T>) => {
      if (born !== era) return;
      kept.set(key, change instanceof Function ? change(read()) : change);
      announce();
    },
    [key, read, born],
  );
  return [value, set] as const;
}

export function forget() {
  kept.clear();
  owner = undefined;
  era++;
  announce();
}
/** La saisie appartient à un seul compte. Un autre compte n'en voit jamais rien. */
export function keepFor(user: string) {
  if (owner !== undefined && owner !== user) forget();
  owner = user;
}
