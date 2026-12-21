import { startCapture, type Capture } from "./capture";
import { createTranscriber } from "./whisper";
import { createWakeDetector } from "./wake";
import type { Phrase } from "./wake/profile";

export type Stage =
  | "off"
  | "starting"
  | "standby"
  | "listening"
  | "loading"
  | "transcribing"
  | "speaking";
type Snapshot = {
  stage: Stage;
  level: number;
  progress: number;
  notice: string;
  loadMs?: number;
  transcriptMs?: number;
  ready: boolean;
};
const initial: Snapshot = { stage: "off", level: 0, progress: 0, notice: "", ready: false };

function chime() {
  try {
    const context = new AudioContext();
    const osc = context.createOscillator();
    const gain = context.createGain();
    const t = context.currentTime;
    osc.frequency.value = 740;
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain).connect(context.destination);
    osc.start(t);
    osc.stop(t + 0.13);
    window.setTimeout(() => void context.close().catch(() => {}), 300);
  } catch {
    /* Le titre et les fils de voix restent visibles sans sortie audio. */
  }
}

export function localFrenchVoice() {
  const voices = window.speechSynthesis
    ?.getVoices()
    .filter((v) => v.localService && /^fr(-|_|$)/i.test(v.lang));
  return voices?.find((v) => /^fr[-_]ca$/i.test(v.lang)) ?? voices?.[0];
}

/** Une seule session possède le micro. L'identifiant invalide les retours tardifs. */
export class VoiceSession {
  readonly detector = createWakeDetector();
  private readonly whisper = createTranscriber();
  private snapshot: Snapshot = initial;
  private listeners = new Set<() => void>();
  private capture?: Capture;
  private epoch = 0;
  private standby = false;
  private speechTimeout?: number;
  private audio?: Float32Array;
  private readAloud = false;
  private phrase: Phrase = "nova";
  setReading(enabled: boolean) {
    this.readAloud = enabled;
  }
  setPhrase(phrase: Phrase) {
    this.phrase = phrase;
  }
  constructor(private onText: (text: string) => string | Promise<string>) {}

  get = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
  private live(id: number) {
    return id === this.epoch && !document.hidden && navigator.onLine;
  }

  cancel = (notice = "") => {
    ++this.epoch;
    this.standby = false;
    this.capture?.cancel();
    this.capture = undefined;
    this.detector.stop();
    this.audio?.fill(0);
    this.audio = undefined;
    clearTimeout(this.speechTimeout);
    if (this.snapshot.stage === "speaking") window.speechSynthesis?.cancel();
    if (["loading", "transcribing"].includes(this.snapshot.stage)) {
      this.whisper.dispose();
      this.set({ ready: false });
    }
    this.set({ stage: "off", notice, progress: 0, level: 0 });
  };
  dispose = () => {
    this.cancel();
    this.whisper.dispose();
    this.detector.dispose();
    this.set({ ready: false });
  };
  private fail(id: number, error: unknown) {
    if (id !== this.epoch) return;
    this.cancel(error instanceof Error ? error.message : "Micro indisponible. Écris ta demande.");
  }

  private async load(id: number) {
    if (this.snapshot.ready) return;
    this.set({ stage: "loading", progress: 0 });
    const start = performance.now();
    await this.whisper.prepare((progress) => {
      if (this.live(id)) this.set({ progress });
    });
    if (this.live(id)) this.set({ ready: true, loadMs: Math.round(performance.now() - start) });
  }
  async prepare() {
    this.cancel();
    const id = this.epoch;
    if (!this.live(id)) return;
    try {
      await this.load(id);
      if (this.live(id)) this.set({ stage: "off", notice: "Whisper est prêt sur cet appareil." });
    } catch (error) {
      this.fail(id, error);
    }
  }

  async enableStandby() {
    this.cancel();
    this.standby = true;
    await this.rest(this.epoch);
  }
  private async rest(id: number, notice = "") {
    if (!this.live(id)) return;
    this.set({ stage: this.standby ? "starting" : "off", level: 0, notice });
    if (!this.standby) return;
    try {
      await this.detector.start(
        () => {
          if (this.live(id)) {
            chime();
            window.setTimeout(() => {
              if (this.live(id)) void this.listen();
            }, 160);
          }
        },
        (error) => this.fail(id, error),
        this.phrase,
      );
      if (this.live(id)) this.set({ stage: "standby" });
    } catch (error) {
      this.fail(id, error);
    }
  }

  stopRecording() {
    this.capture?.stop();
  }
  async listen() {
    if (this.snapshot.stage !== "standby") this.cancel();
    else this.detector.stop();
    const id = ++this.epoch;
    if (!this.live(id)) return;
    this.set({ stage: "starting", notice: "" });
    try {
      this.capture = startCapture({
        onReady: () => {
          if (this.live(id)) this.set({ stage: "listening" });
        },
        onLevel: (level) => {
          if (this.live(id)) this.set({ level });
        },
      });
      const result = await this.capture.result;
      if (!this.live(id)) {
        if ("pcm" in result) result.pcm.fill(0);
        return;
      }
      this.capture = undefined;
      if (!("pcm" in result)) {
        if (result.reason === "limit")
          return this.rest(id, "Limite de 15 secondes. Dicte une phrase plus courte.");
        return this.rest(id, "Je n'ai rien entendu. Réessaie ou écris ta demande.");
      }
      this.audio = result.pcm;
      this.set({ level: 0 });
      await this.load(id);
      if (!this.live(id)) return;
      this.set({ stage: "transcribing" });
      const start = performance.now();
      const transcript = this.whisper.transcribe(result.pcm);
      result.pcm.fill(0);
      this.audio = undefined;
      const text = (await transcript).trim();
      if (!this.live(id)) return;
      this.set({ transcriptMs: Math.round(performance.now() - start) });
      if (!text) return this.rest(id, "Aucun mot reconnu. Réessaie ou écris ta demande.");
      // Le micro reste coupé pendant la commande. Une déconnexion ou un dialogue
      // de confirmation doit aussi empêcher la lecture et le retour en veille.
      this.set({ stage: "off" });
      const feedback = await this.onText(text);
      if (!this.live(id)) return;
      const voice = this.readAloud && localFrenchVoice();
      if (!voice) return this.rest(id);
      const utterance = new SpeechSynthesisUtterance(feedback);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      this.set({ stage: "speaking" });
      const done = () => {
        if (!this.live(id) || this.snapshot.stage !== "speaking") return;
        clearTimeout(this.speechTimeout);
        void this.rest(id);
      };
      utterance.onend = utterance.onerror = done;
      this.speechTimeout = window.setTimeout(
        () => {
          if (this.live(id)) this.cancel("Lecture interrompue.");
          // Une longue note se lit jusqu'au bout : environ quatorze signes par seconde.
        },
        12_000 + feedback.length * 110,
      );
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      this.fail(id, error);
    }
  }
}
