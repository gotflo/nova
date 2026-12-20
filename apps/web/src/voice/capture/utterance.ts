const SAMPLE_RATE = 16_000;
const FRAME_MS = 40;
const FRAME_LENGTH = (SAMPLE_RATE * FRAME_MS) / 1_000;
export const INITIAL_SILENCE_MS = 5_000;
export const MAX_DURATION_MS = 15_000;
const PAUSE_MS = 1_200;
const PADDING_FRAMES = 6;

export type CaptureResult =
  | { reason: "manual" | "silence"; pcm: Float32Array }
  | { reason: "empty" | "limit" | "cancelled" };

// Un seul tampon de 480 000 octets à 16 kHz, sous le plafond de 2 Mo.
export class Utterance {
  private readonly audio = new Float32Array((MAX_DURATION_MS * SAMPLE_RATE) / 1_000);
  private frames = 0;
  private consecutive = 0;
  private firstVoice = -1;
  private lastVoice = 0;
  private noiseFloor = 0;

  get heardSpeech() {
    return this.firstVoice >= 0;
  }

  push(frame: Float32Array) {
    if (frame.length !== FRAME_LENGTH) throw new Error("Trame audio incomplète.");
    this.audio.set(frame, this.frames * FRAME_LENGTH);
    this.frames++;

    let energy = 0;
    for (const sample of frame) energy += sample * sample;
    const rms = Math.sqrt(energy / FRAME_LENGTH);
    if (!Number.isFinite(rms)) throw new Error("Son illisible.");

    // Deux trames sonores consécutives évitent qu'un clic lance Whisper.
    // N'estimer le bruit ambiant que dans les trames sous le seuil.
    if (rms >= Math.max(0.008, this.noiseFloor * 2.5)) {
      this.consecutive++;
      if (this.consecutive === 2 && !this.heardSpeech) this.firstVoice = this.frames - 2;
      this.lastVoice = this.frames;
    } else {
      this.consecutive = 0;
      this.noiseFloor += (rms - this.noiseFloor) * 0.1;
    }

    const level = Math.min(1, rms * 8);
    const duration = this.frames * FRAME_MS;
    if (!this.heardSpeech && duration >= INITIAL_SILENCE_MS) return { level, end: "empty" as const };
    if (this.heardSpeech && (this.frames - this.lastVoice) * FRAME_MS >= PAUSE_MS) {
      return { level, end: "silence" as const };
    }
    if (duration >= MAX_DURATION_MS) return { level, end: "limit" as const };
    return { level };
  }

  finish(reason: CaptureResult["reason"]): CaptureResult {
    try {
      if (reason !== "manual" && reason !== "silence") return { reason };
      if (!this.heardSpeech) return { reason: "empty" };
      const start = Math.max(0, this.firstVoice - PADDING_FRAMES);
      const end = Math.min(this.frames, this.lastVoice + PADDING_FRAMES);
      return { reason, pcm: this.audio.slice(start * FRAME_LENGTH, end * FRAME_LENGTH) };
    } finally {
      this.audio.fill(0);
    }
  }
}
