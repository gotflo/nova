import { INITIAL_SILENCE_MS, MAX_DURATION_MS, Utterance, type CaptureResult } from "./utterance";

export type { CaptureResult } from "./utterance";

export interface Capture {
  result: Promise<CaptureResult>;
  stop(): void;
  cancel(): void;
}

export interface CaptureOptions {
  onReady?: () => void;
  /** Intensité entre 0 et 1, 25 fois par seconde. */
  onLevel?: (level: number) => void;
}

function microphoneError(error: unknown) {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return new Error(
        "Le micro est désactivé. Écris ta demande ou autorise le micro dans les réglages de ton navigateur.",
      );
    case "NotFoundError":
    case "OverconstrainedError":
      return new Error("Aucun micro disponible. Branche un micro ou écris ta demande.");
    case "NotReadableError":
      return new Error(
        "Le micro est inaccessible. Ferme les autres applications qui l’utilisent ou écris ta demande.",
      );
    default:
      return new Error("Impossible de lire le son. Réessaie ou écris ta demande.");
  }
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

/** À appeler sur une action explicite ou après le signal du détecteur. */
export function startCapture({ onReady, onLevel }: CaptureOptions = {}): Capture {
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let closed = false;
  let initialTimer: number | undefined;
  let deadline: number | undefined;
  const utterance = new Utterance();
  let resolve!: (value: CaptureResult) => void;
  let reject!: (reason: Error) => void;
  const result = new Promise<CaptureResult>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });

  function finish(reason: CaptureResult["reason"] | Error) {
    if (closed) return;
    closed = true;
    clearTimeout(initialTimer);
    clearTimeout(deadline);
    if (stream) stopTracks(stream);
    if (node) {
      node.port.onmessage = null;
      node.port.close();
      node.disconnect();
    }
    void context?.close().catch(() => {});
    stream = undefined;
    node = undefined;
    context = undefined;
    if (reason instanceof Error) {
      utterance.finish("cancelled");
      reject(reason);
    } else {
      resolve(utterance.finish(reason));
    }
  }

  function receive(event: MessageEvent<Float32Array>) {
    if (closed) return;
    try {
      const { level, end } = utterance.push(event.data);
      onLevel?.(level);
      if (end) finish(end);
    } catch (error) {
      finish(microphoneError(error));
    }
  }

  async function openMicrophone() {
    const input = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    // Une permission accordée après annulation ne doit jamais relancer la prise.
    if (closed) {
      stopTracks(input);
      return;
    }
    stream = input;
    for (const track of stream.getAudioTracks()) {
      track.onended = () =>
        finish(new Error("Le micro a été déconnecté. Réessaie ou écris ta demande."));
    }
    // Une suspension du contexte ou une erreur du module ne doit pas garder le micro ouvert.
    deadline = window.setTimeout(() => finish(microphoneError(null)), 5_000);
  }

  async function begin() {
    if (typeof window === "undefined" || !window.isSecureContext) {
      finish(
        new Error("Le micro exige une connexion sécurisée. Ouvre NOVA en HTTPS ou écris ta demande."),
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
      finish(new Error("Ce navigateur ne prend pas en charge le micro de NOVA. Écris ta demande."));
      return;
    }
    context = new AudioContext();
    // Démarrer le contexte dans le geste d'origine, avant toute attente sur la permission.
    await Promise.all([
      context.resume(),
      context.audioWorklet.addModule("/pcm-worklet.js"),
      openMicrophone(),
    ]);
    if (closed || !stream) return;
    if (context.state !== "running" || stream.getAudioTracks()[0]?.readyState !== "live") {
      finish(new Error("Le micro a été interrompu. Réessaie au premier plan ou écris ta demande."));
      return;
    }

    const input = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "nova-pcm", { channelCount: 1, channelCountMode: "explicit" });
    node.onprocessorerror = () => finish(microphoneError(null));
    node.port.onmessage = receive;
    // Atténuer les fréquences au-delà de la bande utile avant la conversion à 16 kHz.
    if (context.sampleRate > 16_000) {
      const lowpass = context.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 7_200;
      input.connect(lowpass).connect(node);
    } else {
      input.connect(node);
    }
    node.connect(context.destination);
    clearTimeout(deadline);
    initialTimer = window.setTimeout(() => {
      if (!utterance.heardSpeech) finish("empty");
    }, INITIAL_SILENCE_MS);
    deadline = window.setTimeout(() => finish("limit"), MAX_DURATION_MS);
    onReady?.();
  }

  void begin().catch((error) => finish(microphoneError(error)));
  return { result, stop: () => finish("manual"), cancel: () => finish("cancelled") };
}
