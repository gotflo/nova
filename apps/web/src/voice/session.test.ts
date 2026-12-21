import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CaptureOptions, CaptureResult } from "./capture";
import { VoiceSession } from "./session";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(async () => {}),
  transcribe: vi.fn(async () => "Demain à 18h"),
  dispose: vi.fn(),
  cancel: vi.fn(),
  capture: vi.fn<() => Promise<CaptureResult>>(),
}));
vi.mock("./whisper", () => ({ createTranscriber: () => mocks }));
vi.mock("./capture", () => ({
  startCapture: (options: CaptureOptions) => {
    options.onReady?.();
    return { result: mocks.capture(), cancel: mocks.cancel, stop: vi.fn() };
  },
}));
beforeEach(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it("ne lance pas le micro caché ou hors ligne", async () => {
  const session = new VoiceSession(vi.fn());
  vi.stubGlobal("document", { hidden: true });
  await session.listen();
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("navigator", { onLine: false });
  await session.listen();
  expect(mocks.capture).not.toHaveBeenCalled();
});
it("invalide une prise terminée tardivement après coupure", async () => {
  const received = vi.fn();
  const session = new VoiceSession(received);
  const pcm = new Float32Array([1]);
  mocks.capture.mockResolvedValueOnce({ reason: "silence", pcm });
  const operation = session.listen();
  session.cancel();
  await operation;
  expect(mocks.cancel).toHaveBeenCalled();
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(pcm[0]).toBe(0);
  expect(received).not.toHaveBeenCalled();
});
it("supprime les échantillons et ne transmet pas une réponse après l'annulation du worker", async () => {
  const received = vi.fn();
  const session = new VoiceSession(received);
  const pcm = new Float32Array([1]);
  mocks.capture.mockResolvedValueOnce({ reason: "manual", pcm });
  let release!: (text: string) => void;
  mocks.transcribe.mockImplementationOnce(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  const operation = session.listen();
  await vi.waitFor(() => expect(session.get().stage).toBe("transcribing"));
  expect(pcm[0]).toBe(0);
  session.cancel();
  release("Demain à 18h");
  await operation;
  expect(mocks.dispose).toHaveBeenCalled();
  expect(received).not.toHaveBeenCalled();
  expect(session.get().stage).toBe("off");
});
it("un silence ou une phrase coupée n'est jamais transmis à Whisper", async () => {
  const session = new VoiceSession(vi.fn());
  for (const reason of ["limit", "empty"] as const) {
    mocks.capture.mockResolvedValueOnce({ reason });
    await session.listen();
    expect(session.get().stage).toBe("off");
  }
  expect(mocks.transcribe).not.toHaveBeenCalled();
});

it("ne lit pas une réponse IA reçue après la fin de la session", async () => {
  const voices = vi.fn(() => [{ localService: true, lang: "fr-CA" }]);
  vi.stubGlobal("window", { speechSynthesis: { getVoices: voices } });
  let release!: (value: string) => void;
  const reply = new Promise<string>((resolve) => {
    release = resolve;
  });
  const receive = vi.fn(() => reply);
  const session = new VoiceSession(receive);
  session.setReading(true);
  mocks.capture.mockResolvedValueOnce({ reason: "manual", pcm: new Float32Array([1]) });
  const operation = session.listen();
  await vi.waitFor(() => expect(receive).toHaveBeenCalledWith("Demain à 18h"));
  expect(session.get().stage).toBe("off");
  session.dispose();
  release("Tâche reportée.");
  await operation;
  expect(voices).not.toHaveBeenCalled();
  expect(session.get().stage).toBe("off");
});
