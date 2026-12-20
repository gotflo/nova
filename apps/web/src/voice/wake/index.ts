import { hasSignal, openAudio } from "./audio";
import type { Example } from "./model";
import { classify, getProfile, LABELS, saveProfile, type Phrase, type WakeLabel } from "./profile";

export type { Phrase, WakeLabel } from "./profile";
export const MIN_EXAMPLES = 3;

function explain(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return new Error("Le micro est désactivé. Autorise le micro dans les réglages de ton navigateur.");
    }
    if (error.name !== "AbortError")
      return new Error("Le micro est indisponible. Réessaie ou écris ta demande.");
  }
  return error instanceof Error ? error : new Error("Le réveil vocal est indisponible.");
}

export function createWakeDetector() {
  const examples: Example[] = [];
  let session: AbortController | undefined;

  function stop() {
    session?.abort();
    session = undefined;
  }

  function begin() {
    stop();
    if (document.hidden) throw new DOMException("Veille interrompue", "AbortError");
    const active = new AbortController();
    session = active;
    const { signal } = active;
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) active.abort();
      },
      { signal },
    );
    window.addEventListener("pagehide", () => active.abort(), { signal });
    return active;
  }

  async function prepare() {
    try {
      await (await import("./model")).prepare();
    } catch {
      throw new Error("Impossible de charger le détecteur sur cet appareil. Utilise « Parler ».");
    }
  }

  async function collect(label: WakeLabel, onListening?: () => void) {
    const active = begin();
    const { signal } = active;
    try {
      await prepare();
      const listen = await openAudio(signal, (error) => active.abort(error));
      const spectrum = await new Promise<Float32Array>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        listen(resolve);
        onListening?.();
      });
      if (label !== "noise" && !hasSignal(spectrum)) {
        throw new Error("Je n’ai pas entendu de voix. Rapproche-toi du micro et recommence.");
      }
      const vector = await (await import("./model")).embed(spectrum);
      signal.throwIfAborted();
      examples.push({ label, vector });
    } catch (error) {
      throw explain(error);
    } finally {
      active.abort();
    }
  }

  function forgetExamples() {
    examples.forEach(({ vector }) => vector.fill(0));
    examples.length = 0;
  }

  async function train(onProgress?: (percent: number) => void) {
    if (LABELS.some((label) => examples.filter((x) => x.label === label).length < MIN_EXAMPLES)) {
      throw new Error(`Il faut au moins ${MIN_EXAMPLES} prises par catégorie.`);
    }
    const active = begin();
    try {
      const model = await import("./model");
      active.signal.throwIfAborted();
      const profile = await model.fit(examples, active.signal, onProgress);
      active.signal.throwIfAborted();
      saveProfile(profile);
      forgetExamples();
    } finally {
      active.abort();
    }
  }

  async function start(onDetected: () => void, onError?: (error: Error) => void, phrase?: Phrase) {
    const active = begin();
    const { signal } = active;
    let started = false;
    function fail(error: unknown) {
      if (signal.aborted) return;
      active.abort(explain(error));
      if (started) onError?.(signal.reason);
    }
    try {
      const profile = getProfile();
      if (!profile) throw new Error("Configure le mot d’activation avant de lancer la veille.");
      await prepare();
      const model = await import("./model");
      const listen = await openAudio(signal, fail);
      let busy = false;
      let previous: Phrase | null = null;
      listen(async (spectrum) => {
        if (busy) return;
        if (!hasSignal(spectrum)) {
          previous = null;
          return;
        }
        busy = true;
        try {
          const vector = await model.embed(spectrum);
          if (signal.aborted) return;
          const candidate = classify(vector, profile, phrase);
          // Deux fenêtres consécutives réduisent les déclenchements isolés.
          if (candidate && previous === candidate) {
            active.abort(); // Libérer le micro avant de passer à la dictée.
            onDetected();
          }
          previous = candidate;
        } catch (error) {
          fail(error);
        } finally {
          busy = false;
        }
      });
      started = true;
    } catch (error) {
      active.abort();
      throw explain(error);
    }
  }

  return {
    prepare,
    async hasProfile() {
      return getProfile() !== null;
    },
    collect,
    train,
    start,
    stop,
    async clear() {
      stop();
      forgetExamples();
      saveProfile(null);
    },
    dispose() {
      stop();
      forgetExamples();
    },
  };
}
