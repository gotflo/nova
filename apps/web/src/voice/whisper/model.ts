export const MODEL = "onnx-community/whisper-base";
export const REVISION = "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c";

// Tailles de la révision épinglée. Les deux fichiers arrivent en parallèle.
const weights = new Map([
  ["onnx/encoder_model_quantized.onnx", 23_201_314],
  ["onnx/decoder_model_merged_quantized.onnx", 53_693_315],
]);
const total = Array.from(weights.values()).reduce((sum, n) => sum + n, 0);

export function modelProgress(report: (percent: number) => void) {
  const loaded = new Map<string, number>();
  let previous = 0;
  return (event: { status: string; file?: string; loaded?: number }) => {
    const { file, status } = event;
    if (!file || (status !== "progress" && status !== "done")) return;
    const size = weights.get(file);
    if (!size) return;
    const bytes = status === "done" ? size : Math.min(event.loaded ?? 0, size);
    loaded.set(file, Math.max(loaded.get(file) ?? 0, bytes));
    const bytesLoaded = Array.from(loaded.values()).reduce((sum, n) => sum + n, 0);
    // Le client indique 100 % une fois les sessions ONNX initialisées.
    const percent = Math.min(99, Math.floor((bytesLoaded / total) * 100));
    if (percent > previous) {
      previous = percent;
      report(percent);
    }
  };
}

export type Request = { type: "prepare" } | { type: "transcribe"; pcm: Float32Array };
export type Response =
  | { type: "progress"; percent: number }
  | { type: "ready" }
  | { type: "result"; text: string }
  | { type: "error" };
