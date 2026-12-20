// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

const source = readFileSync(new URL("../../../public/pcm-worklet.js", import.meta.url), "utf8");

it.each([16_000, 44_100, 48_000])(
  "convertit une seconde à %i Hz en 16 000 valeurs PCM",
  (sampleRate) => {
    const frames: Float32Array[] = [];
    type Processor = { process(inputs: Float32Array[][]): boolean };
    let worklet!: Processor;
    runInNewContext(source, {
      sampleRate,
      AudioWorkletProcessor: class {
        port = { postMessage: (data: Float32Array) => frames.push(data) };
      },
      registerProcessor(name: string, constructor: new () => Processor) {
        expect(name).toBe("nova-pcm");
        worklet = new constructor();
      },
    });

    const signal = Float32Array.from({ length: sampleRate }, (_, i) =>
      Math.sin((2 * Math.PI * 440 * i) / sampleRate),
    );
    for (let i = 0; i < signal.length; i += 128) {
      worklet.process([[signal.subarray(i, i + 128)]]);
    }
    expect(frames).toHaveLength(25);
    const pcm = frames.flatMap((frame) => [...frame]);
    expect(pcm).toHaveLength(16_000);
    const error = pcm.reduce(
      (max, value, i) => Math.max(max, Math.abs(value - Math.sin((2 * Math.PI * 440 * i) / 16_000))),
      0,
    );
    expect(error).toBeLessThan(0.07);
  },
);
