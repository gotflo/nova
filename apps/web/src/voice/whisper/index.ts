import type { Request, Response } from "./model";

type Progress = (percent: number) => void;

const prepareError = "Impossible de charger Whisper. Réessaie ou écris ta demande.";
const transcriptionError = "Transcription indisponible. Réessaie ou écris ta demande.";

/** Un worker à la demande. Aucune requête réseau pour l'audio ou le résultat. */
export function createTranscriber() {
  let worker: Worker | undefined;
  let ready = false;
  let cancel: ((reason: Error) => void) | undefined;

  function stop() {
    worker?.terminate();
    worker = undefined;
    ready = false;
  }

  function run(request: Request, onProgress?: Progress): Promise<string> {
    if (cancel) throw new Error("Whisper est déjà en cours d’utilisation.");
    const loading = request.type === "prepare";
    const error = new Error(loading ? prepareError : transcriptionError);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => fail(error), loading ? 240_000 : 60_000);
      function release() {
        clearTimeout(timeout);
        cancel = undefined;
        if (worker) {
          worker.onmessage = null;
          worker.onmessageerror = null;
          worker.onerror = null;
        }
      }

      function fail(reason: Error) {
        release();
        stop();
        reject(reason);
      }
      cancel = fail;
      try {
        worker ??= new Worker(new URL("./whisper.worker.ts", import.meta.url), {
          type: "module",
          name: "nova-whisper",
        });
        worker.onmessageerror = worker.onerror = () => fail(error);
        worker.onmessage = ({ data }: MessageEvent<Response>) => {
          if (loading && data.type === "progress") {
            onProgress?.(data.percent);
          } else if (loading && data.type === "ready") {
            release();
            ready = true;
            resolve("");
          } else if (!loading && data.type === "result") {
            release();
            resolve(data.text);
          } else {
            fail(error);
          }
        };
        if (request.type === "transcribe") {
          worker.postMessage(request, [request.pcm.buffer]);
        } else {
          worker.postMessage(request);
        }
      } catch {
        fail(error);
      }
    });
  }

  return {
    async prepare(onProgress: Progress) {
      if (!ready) {
        onProgress(0);
        await run({ type: "prepare" }, onProgress);
      }
      onProgress(100);
    },
    async transcribe(pcm: Float32Array) {
      // Un seul canal à 16 kHz, 15 secondes maximum. Copier uniquement la
      // fenêtre utile avant de transférer sa propriété au worker.
      if (!ready || !pcm.length || pcm.length > 15 * 16_000 || !pcm.every(Number.isFinite)) {
        throw new Error(transcriptionError);
      }
      return run({ type: "transcribe", pcm: pcm.slice() });
    },
    dispose() {
      if (cancel) cancel(new DOMException("Écoute annulée", "AbortError"));
      else stop();
    },
  };
}
