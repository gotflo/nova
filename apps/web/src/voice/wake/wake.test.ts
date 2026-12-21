import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWakeDetector } from "./index";
import { classify, getProfile, LABELS, saveProfile, WIDTH } from "./profile";

const fakeModel = vi.hoisted(() => ({
  prepare: vi.fn(async () => {}),
  embed: vi.fn(async () => new Float32Array(2_000)),
}));
vi.mock("./model", () => fakeModel);

const detectorProfile = { weights: Array(WIDTH * 4).fill(0), bias: [10, 0, 0, 0] };
const getUserMedia = vi.fn<() => Promise<MediaStream>>();
const close = vi.fn(async () => {});
const track = Object.assign(new EventTarget(), { stop: vi.fn(), readyState: "live" });
const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;

class FakeAudioContext {
  state = "running";
  sampleRate = 48_000;
  close = close;
  async resume() {}
  createMediaStreamSource() {
    return { connect() {} };
  }
  createAnalyser() {
    return {
      frequencyBinCount: 1024,
      getFloatFrequencyData(data: Float32Array) {
        data.fill(-40);
      },
    };
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  const store = new Map();
  vi.stubGlobal("localStorage", {
    setItem: store.set.bind(store),
    getItem: store.get.bind(store),
    removeItem: store.delete.bind(store),
  });
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("window", Object.assign(new EventTarget(), { AudioContext: FakeAudioContext }));
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  getUserMedia.mockResolvedValue(stream);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Veille locale", () => {
  it("refuse la veille sans profil et l'entraînement sans exemples, sans ouvrir le micro", async () => {
    const detector = createWakeDetector();
    await detector.prepare();
    await expect(detector.start(vi.fn())).rejects.toThrow("Configure");
    await expect(detector.train()).rejects.toThrow("prises");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("ignore les voisins, le bruit, un mot désactivé et les scores ambigus", () => {
    const input = new Float32Array(WIDTH);
    expect(classify(input, detectorProfile, "ok-nova")).toBeNull();
    for (const bias of [
      [0, 0, 0, 0],
      [0, 0, 10, 0],
      [0, 0, 0, 10],
    ]) {
      expect(classify(input, { ...detectorProfile, bias })).toBeNull();
    }
    expect(classify(input, { ...detectorProfile, bias: [0, 10, 0, 0] }, "ok-nova")).toBe("ok-nova");
  });

  it("attend deux fenêtres, coupe le micro avant de réveiller et permet l'effacement", async () => {
    saveProfile(detectorProfile);
    const detector = createWakeDetector();
    const onDetected = vi.fn(() => expect(track.stop).toHaveBeenCalledOnce());
    await detector.start(onDetected);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onDetected).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onDetected).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(fakeModel.embed).toHaveBeenCalledTimes(2);
    await detector.clear();
    expect(await detector.hasProfile()).toBe(false);
    expect(getProfile()).toBeNull();
  });

  it("libère une permission tardive sans démarrer de prise en arrière-plan", async () => {
    const detector = createWakeDetector();
    let grant!: (media: MediaStream) => void;
    getUserMedia.mockReturnValueOnce(
      new Promise((resolve) => {
        grant = resolve;
      }),
    );
    const listening = vi.fn();
    const collecting = expect(detector.collect("nova", listening)).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    window.dispatchEvent(new Event("pagehide"));
    await collecting;
    grant(stream);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(listening).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("ferme le contexte en cas de refus et ne lance pas de nouvelle tentative", async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    const detector = createWakeDetector();
    await expect(detector.collect("nova")).rejects.toThrow("désactivé");
    expect(close).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("arrête la détection quand la page est masquée, même si elle revient ensuite", async () => {
    saveProfile(detectorProfile);
    const detector = createWakeDetector();
    const onDetected = vi.fn();
    await detector.start(onDetected);
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(onDetected).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("accepte un remontage après plusieurs nettoyages et coupe toutes les pistes", async () => {
    saveProfile(detectorProfile);
    const detector = createWakeDetector();
    for (let i = 0; i < 3; i++) {
      await detector.start(vi.fn());
      detector.dispose();
      detector.dispose();
    }
    expect(close).toHaveBeenCalledTimes(3);
    expect(track.stop).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("entraîne réellement une tête TensorFlow sur des vecteurs synthétiques séparables", async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  const { fit } = await vi.importActual<typeof import("./model")>("./model");
  const tf = await import("@tensorflow/tfjs");
  const initial = tf.memory().numTensors;
  const examples = LABELS.map((label, i) => {
    const vector = new Float32Array(WIDTH);
    vector.fill(0.1, i * 100, (i + 1) * 100);
    return { label, vector };
  });
  const profile = await fit(examples, new AbortController().signal);
  expect(tf.memory().numTensors).toBe(initial);
  expect(classify(examples[0].vector, profile)).toBe("nova");
  expect(classify(examples[1].vector, profile)).toBe("ok-nova");
  expect(classify(examples[2].vector, profile)).toBeNull();
  expect(classify(examples[3].vector, profile)).toBeNull();
});
