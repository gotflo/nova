import type { AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { MODEL, REVISION, modelProgress, type Request, type Response } from "./model";

let recognizer: AutomaticSpeechRecognitionPipeline | undefined;

function send(message: Response) {
  self.postMessage(message);
}

async function load() {
  const assets = new URL("/whisper/", self.location.origin).href;
  const moduleURL = assets + "transformers.min.js";
  const { env, pipeline }: typeof import("@huggingface/transformers") = await import(
    /* webpackIgnore: true */ moduleURL
  );

  env.allowLocalModels = false;
  env.useBrowserCache = typeof caches !== "undefined";
  const wasm = env.backends.onnx.wasm;
  if (!wasm) throw new Error("WebAssembly indisponible");
  wasm.wasmPaths = assets;
  wasm.numThreads = 1;
  wasm.proxy = false;

  return pipeline("automatic-speech-recognition", MODEL, {
    revision: REVISION,
    device: "wasm",
    dtype: "q8",
    progress_callback: modelProgress((percent) => send({ type: "progress", percent })),
  });
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if (data.type === "prepare") {
      recognizer ??= await load();
      send({ type: "ready" });
      return;
    }

    if (!recognizer) throw new Error("Whisper indisponible");
    const result = await recognizer(data.pcm, {
      language: "fr",
      task: "transcribe",
      max_new_tokens: 128,
    });
    const text = (Array.isArray(result) ? result[0]?.text : result.text)?.trim();
    send({ type: "result", text: text ?? "" });
  } catch {
    // Ne jamais journaliser les entrées vocales ou le texte.
    send({ type: "error" });
  } finally {
    if (data.type === "transcribe") data.pcm.fill(0);
  }
};
