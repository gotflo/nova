// Speech Commands écoute via son propre getUserMedia, impossible à interrompre
// pendant collectExample. NOVA gère les pistes et fournit le même BROWSER_FFT.
const SAMPLE_RATE = 44_100;
const HOP = 1024;
export const FRAMES = 43;
export const BINS = 232;
const STEP = 5; // Une fenêtre glissante toutes les ~116 ms.

function closeStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

/** Le propriétaire doit annuler le signal à la fin, même sur erreur. */
export async function openAudio(signal: AbortSignal, onError: (error: Error) => void) {
  signal.throwIfAborted();
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
    throw new Error("Le micro nécessite un navigateur compatible et une page sécurisée.");
  }

  const context = new AudioContext();
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const windowData = new Float32Array(FRAMES * BINS);
  const close = () => {
    clearInterval(timer);
    clearTimeout(deadline);
    windowData.fill(0);
    if (stream) closeStream(stream);
    void context.close().catch(() => {});
  };
  signal.addEventListener("abort", close, { once: true });

  const media = navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  // L'autorisation du navigateur peut arriver après un arrêt ou un changement d'onglet.
  const ready = media.then((result) => {
    if (signal.aborted) {
      closeStream(result);
      throw signal.reason;
    }
    stream = result;
    deadline = setTimeout(() => onError(new Error("Le micro ne répond pas. Réessaie.")), 5_000);
    return result;
  });
  const cancelled = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const [input] = await Promise.race([Promise.all([ready, context.resume()]), cancelled]);
  clearTimeout(deadline);
  signal.throwIfAborted();
  if (context.state !== "running" || input.getAudioTracks()[0]?.readyState !== "live") {
    throw new Error("Le micro est interrompu. Réessaie au premier plan.");
  }

  const source = context.createMediaStreamSource(input);
  const analyser = context.createAnalyser();
  analyser.fftSize = HOP * 2;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  const bins = new Float32Array(analyser.frequencyBinCount);
  const binIndex = Array.from({ length: BINS }, (_, i) =>
    Math.round((i * SAMPLE_RATE) / context.sampleRate),
  );
  let count = 0;
  const interrupted = () => {
    if (!signal.aborted) onError(new Error("La capture du micro a été interrompue."));
  };
  input.getAudioTracks()[0].addEventListener("ended", interrupted, { once: true, signal });

  return function listen(onSpectrum: (spectrum: Float32Array) => void) {
    signal.throwIfAborted();
    timer = setInterval(
      () => {
        if (signal.aborted) return;
        if (context.state !== "running") return interrupted();
        try {
          analyser.getFloatFrequencyData(bins);
          windowData.copyWithin(0, BINS);
          for (let i = 0; i < BINS; i++) {
            const value = bins[binIndex[i]];
            windowData[windowData.length - BINS + i] = Number.isFinite(value) ? value : -120;
          }
          count++;
          if (count >= FRAMES && (count - FRAMES) % STEP === 0) onSpectrum(windowData.slice());
        } catch {
          interrupted();
        }
      },
      (HOP * 1_000) / SAMPLE_RATE,
    );
  };
}

export function hasSignal(data: Float32Array) {
  return data.some((value) => value > -65);
}
