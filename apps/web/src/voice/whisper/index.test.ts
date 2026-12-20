import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranscriber } from "./index";
import { modelProgress, type Request, type Response } from "./model";

class WorkerDouble {
  static current: WorkerDouble;
  onmessage: ((message: { data: Response }) => void) | null = null;
  postMessage = vi.fn<(request: Request, transfer?: Transferable[]) => void>();
  terminate = vi.fn();

  constructor() {
    WorkerDouble.current = this;
  }
  answer(data: Response) {
    this.onmessage?.({ data });
  }
}

describe("Whisper sur l’appareil", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", WorkerDouble);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("agrège les deux fichiers en parallèle sans atteindre 100 % avant initialisation", () => {
    const percentages: number[] = [];
    const report = modelProgress((value) => percentages.push(value));
    const file = "onnx/encoder_model_quantized.onnx";
    report({ status: "done", file: "tokenizer.json" });
    report({ status: "progress", file, loaded: 10_000_000 });
    report({ status: "progress", file, loaded: 5_000_000 });
    report({ status: "done", file });
    report({ status: "done", file: "onnx/decoder_model_merged_quantized.onnx" });
    expect(percentages).toEqual([13, 30, 99]);
  });

  it("réutilise le worker et ne transfère que les échantillons sélectionnés", async () => {
    const whisper = createTranscriber();
    const report = vi.fn();
    const loading = whisper.prepare(report);
    const worker = WorkerDouble.current;
    worker.answer({ type: "progress", percent: 40 });
    worker.answer({ type: "ready" });
    await loading;
    expect(report.mock.calls).toEqual([[0], [40], [100]]);
    await whisper.prepare(report);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    const pcm = new Float32Array([1, 0.5, 0]);
    const transcription = whisper.transcribe(pcm.subarray(1, 2));
    const [request, transfer] = worker.postMessage.mock.calls[1];
    expect(request).toEqual({ type: "transcribe", pcm: new Float32Array([0.5]) });
    expect(transfer?.[0]).not.toBe(pcm.buffer);
    await expect(whisper.transcribe(pcm)).rejects.toThrow();
    worker.answer({ type: "result", text: "Demain à 18 h" });
    await expect(transcription).resolves.toBe("Demain à 18 h");
    whisper.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("arrête le chargement sans réveiller le client après l’annulation", async () => {
    const whisper = createTranscriber();
    const report = vi.fn();
    const loading = whisper.prepare(report);
    const stale = WorkerDouble.current;
    whisper.dispose();
    stale.answer({ type: "ready" });
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
    expect(report.mock.calls).toEqual([[0]]);
    expect(stale.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("permet de réessayer après échec et refuse une entrée trop longue, vide ou invalide", async () => {
    const whisper = createTranscriber();
    const first = whisper.prepare(vi.fn());
    const failed = WorkerDouble.current;
    failed.answer({ type: "error" });
    await expect(first).rejects.toThrow("écris");
    expect(failed.terminate).toHaveBeenCalledOnce();
    const second = whisper.prepare(vi.fn());
    const worker = WorkerDouble.current;
    worker.answer({ type: "ready" });
    await second;
    for (const pcm of [new Float32Array(), new Float32Array(240_001), new Float32Array([NaN])]) {
      await expect(whisper.transcribe(pcm)).rejects.toThrow("écris");
    }
    expect(worker.postMessage).toHaveBeenCalledOnce();
    const pending = whisper.transcribe(new Float32Array(240_000));
    vi.advanceTimersByTime(60_000);
    await expect(pending).rejects.toThrow("écris");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
