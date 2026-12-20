import * as tf from "@tensorflow/tfjs";
import * as commands from "@tensorflow-models/speech-commands";
import { BINS, FRAMES } from "./audio";
import { LABELS, WIDTH, type WakeLabel } from "./profile";

const EPOCHS = 40;
let base: Promise<commands.SpeechCommandRecognizer> | undefined;

async function load() {
  await tf.ready();
  const url = new URL("/wake/", window.location.origin);
  const recognizer = commands.create(
    "BROWSER_FFT",
    undefined,
    new URL("model.json", url).href,
    new URL("metadata.json", url).href,
  );
  await recognizer.ensureModelLoaded();
  return recognizer;
}

export async function prepare() {
  // Seul le réseau de base est partagé entre les sessions, jamais les exemples.
  base ??= load().catch((error) => {
    base = undefined;
    throw error;
  });
  await base;
}

export async function embed(spectrum: Float32Array) {
  await prepare();
  const recognizer = await base!;
  const input = tf.tidy(() => commands.utils.normalize(tf.tensor4d(spectrum, [1, FRAMES, BINS, 1])));
  try {
    const { embedding } = await recognizer.recognize(input, { includeEmbedding: true });
    if (!embedding) throw new Error("Le modèle de détection est incompatible.");
    try {
      const vector = Float32Array.from(await embedding.data());
      if (vector.length !== WIDTH) throw new Error("Le format de détection est incompatible.");
      const norm = Math.hypot(...vector) || 1;
      return vector.map((value) => value / norm);
    } finally {
      embedding.dispose();
    }
  } finally {
    input.dispose();
  }
}

export type Example = { label: WakeLabel; vector: Float32Array };

// Transfert sur les représentations de Speech Commands. La base reste gelée.
// Le profil contient seulement la nouvelle couche dense à quatre sorties.
export async function fit(
  examples: Example[],
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
) {
  const features = tf.tensor2d(examples.map(({ vector }) => Array.from(vector)));
  const classes = tf.oneHot(
    examples.map(({ label }) => LABELS.indexOf(label)),
    LABELS.length,
  );
  const head = tf.sequential();
  const optimizer = tf.train.adam(0.03);
  try {
    head.add(
      tf.layers.dense({
        inputShape: [WIDTH],
        units: LABELS.length,
        activation: "softmax",
        kernelInitializer: "zeros",
      }),
    );
    head.compile({ loss: "categoricalCrossentropy", optimizer });
    await head.fit(features, classes, {
      epochs: EPOCHS,
      batchSize: examples.length,
      callbacks: {
        onEpochEnd: (epoch) => {
          if (signal.aborted) head.stopTraining = true;
          else onProgress?.(Math.round(((epoch + 1) * 100) / EPOCHS));
        },
      },
    });
    signal.throwIfAborted();
    const [weights, bias] = head.getWeights();
    return { weights: Array.from(await weights.data()), bias: Array.from(await bias.data()) };
  } finally {
    features.dispose();
    classes.dispose();
    head.dispose();
    optimizer.dispose();
  }
}
