// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { startCapture } from "./index";
import { Utterance } from "./utterance";

const voice = new Float32Array(640).fill(0.08);
const silence = new Float32Array(640);

describe("Découpage des commandes", () => {
  it("ignore un clic isolé et revient au repos après 5 secondes", () => {
    const audio = new Utterance();
    audio.push(voice);
    for (let i = 1; i < 124; i++) expect(audio.push(silence).end).toBeUndefined();
    expect(audio.push(silence).end).toBe("empty");
    expect(audio.finish("manual")).toEqual({ reason: "empty" });
  });

  it("attend 1,2 seconde depuis la dernière parole et coupe les silences longs", () => {
    const audio = new Utterance();
    for (let i = 0; i < 100; i++) audio.push(silence);
    audio.push(voice);
    audio.push(voice);
    for (let i = 0; i < 29; i++) expect(audio.push(silence).end).toBeUndefined();
    audio.push(voice);
    for (let i = 0; i < 29; i++) expect(audio.push(silence).end).toBeUndefined();
    expect(audio.push(silence).end).toBe("silence");
    const out = audio.finish("silence");
    expect("pcm" in out && out.pcm.length).toBe((6 + 2 + 29 + 1 + 6) * 640);
  });

  it("rejette une commande coupée au bout de 15 secondes", () => {
    const audio = new Utterance();
    for (let i = 0; i < 374; i++) expect(audio.push(voice).end).toBeUndefined();
    expect(audio.push(voice).end).toBe("limit");
    expect(audio.finish("limit")).toEqual({ reason: "limit" });
  });
});

function simulatedMicrophone() {
  const track = { stop: vi.fn(), onended: () => {}, readyState: "live" };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = vi.fn(async () => stream);
  const port = { onmessage: vi.fn<(event: { data: Float32Array }) => void>(), close: vi.fn() };
  const close = vi.fn(async () => {});
  const resume = vi.fn(async () => {});
  class Context {
    state = "running";
    close = close;
    resume = resume;
    sampleRate = 16_000;
    audioWorklet = { addModule: vi.fn() };
    createMediaStreamSource = () => ({ connect: vi.fn() });
  }
  class Worklet {
    port = port;
    connect = vi.fn();
    disconnect = vi.fn();
  }
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: request } });
  vi.stubGlobal("AudioContext", Context);
  vi.stubGlobal("AudioWorkletNode", Worklet);
  return { track, request, close, port, stream, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Cycle de vie du micro simulé", () => {
  it("n’ouvre aucune piste hors d’un contexte sécurisé", async () => {
    const { request } = simulatedMicrophone();
    vi.stubGlobal("isSecureContext", false);
    await expect(startCapture().result).rejects.toThrow("HTTPS");
    expect(request).not.toHaveBeenCalled();
  });

  it("explique un refus sans relancer la permission", async () => {
    const { request, close } = simulatedMicrophone();
    request.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    await expect(startCapture().result).rejects.toThrow("autorise le micro");
    expect(request).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledOnce();
  });

  it("ferme immédiatement une piste obtenue après annulation", async () => {
    const { request, stream, track } = simulatedMicrophone();
    let allow!: () => void;
    request.mockReturnValue(
      new Promise((resolve) => {
        allow = () => resolve(stream);
      }),
    );
    const onReady = vi.fn();
    const capture = startCapture({ onReady });
    capture.cancel();
    await expect(capture.result).resolves.toEqual({ reason: "cancelled" });
    allow();
    await vi.advanceTimersByTimeAsync(0);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("transmet une seule prise manuelle puis coupe la piste et le contexte", async () => {
    const { track, close, port } = simulatedMicrophone();
    const onLevel = vi.fn();
    const capture = startCapture({ onLevel });
    await vi.advanceTimersByTimeAsync(0);
    port.onmessage({ data: voice });
    port.onmessage({ data: voice });
    capture.stop();
    capture.cancel();
    expect(onLevel).toHaveBeenLastCalledWith(expect.closeTo(0.64));
    await expect(capture.result).resolves.toMatchObject({
      reason: "manual",
      pcm: expect.any(Float32Array),
    });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ne fournit aucun son lors d’une annulation en pleine phrase", async () => {
    const { track, port } = simulatedMicrophone();
    const capture = startCapture();
    await vi.advanceTimersByTimeAsync(0);
    port.onmessage({ data: voice });
    port.onmessage({ data: voice });
    capture.cancel();
    await expect(capture.result).resolves.toEqual({ reason: "cancelled" });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("coupe le micro si le contexte audio ne démarre jamais", async () => {
    const { track, resume } = simulatedMicrophone();
    resume.mockReturnValue(new Promise(() => {}));
    const check = expect(startCapture().result).rejects.toThrow("Impossible de lire le son");
    await vi.advanceTimersByTimeAsync(5_000);
    await check;
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("rejette la prise si la piste disparaît", async () => {
    const { track, port } = simulatedMicrophone();
    const capture = startCapture();
    await vi.advanceTimersByTimeAsync(0);
    port.onmessage({ data: voice });
    port.onmessage({ data: voice });
    track.onended();
    await expect(capture.result).rejects.toThrow("déconnecté");
    expect(track.stop).toHaveBeenCalledOnce();
  });
});
