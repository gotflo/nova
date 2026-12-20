// Test manuel Windows avec voix française SAPI locale. Aucun micro, aucun fichier
// audio, aucun serveur d'inférence. Les poids publics sont téléchargés une fois.
// Ajouter --url http://127.0.0.1:4173 pour tester l'interface de l'export Next.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import ts from "typescript";

function synthesize(phrase) {
  const command = `
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    Add-Type -AssemblyName System.Speech
    $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $voice.SelectVoiceByHints('NotSet', 'NotSet', 0, [cultureinfo]'fr-FR')
    if ($voice.Voice.Culture.Name -notlike 'fr-*') { throw 'Voix française requise' }
    $audio = New-Object System.IO.MemoryStream
    $voice.SetOutputToWaveStream($audio)
    $voice.Speak($env:NOVA_PHRASE_TEST)
    $voice.Dispose()
    [Convert]::ToBase64String($audio.ToArray())
  `;
  return execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(command, "utf16le").toString("base64"),
    ],
    { env: { ...process.env, NOVA_PHRASE_TEST: phrase }, encoding: "utf8", windowsHide: true },
  ).trim();
}

const phrases = ["Douze dollars et cinquante sous.", "Demain à dix-huit heures."];
const expected = [
  /^(?:(?:12|douze) dollars et (?:50|cinquante) sous|12[,.]50\s*\$)[.!]?$/iu,
  /^demain à (?:18|dix[- ]huit)\s*h(?:00|eures)?[.!]?$/iu,
];
async function serveWorker() {
  const files = new Map([["/", ["text/html", "<!doctype html><title>NOVA</title>"]]]);
  for (const name of ["model", "index", "whisper.worker.ts"]) {
    const path = name.endsWith(".ts") ? name : name + ".ts";
    const source = readFileSync(new URL("../src/voice/whisper/" + path, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    files.set("/" + name, ["text/javascript", outputText]);
  }
  for (const name of [
    "transformers.min.js",
    "ort-wasm-simd-threaded.jsep.mjs",
    "ort-wasm-simd-threaded.jsep.wasm",
  ]) {
    const data = readFileSync(new URL("../public/whisper/" + name, import.meta.url));
    files.set("/whisper/" + name, [
      name.endsWith(".wasm") ? "application/wasm" : "text/javascript",
      data,
    ]);
  }
  const server = createServer((req, res) => {
    const file = files.get(req.url);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": file[0] }).end(file[1]);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

async function workerTest(page, audio) {
  const { progress, ...result } = await page.evaluate(async (base64) => {
    const { createTranscriber } = await import("/index");
    const whisper = createTranscriber();
    const context = new OfflineAudioContext(1, 1, 16_000);
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const pcm = (await context.decodeAudioData(bytes.buffer)).getChannelData(0);
    const progress = [];
    const t0 = performance.now();
    await whisper.prepare((p) => progress.push(p));
    const t1 = performance.now();
    const text = await whisper.transcribe(pcm);
    const t2 = performance.now();
    whisper.dispose();
    return { text, progress, chargementMs: Math.round(t1 - t0), transcriptionMs: Math.round(t2 - t1) };
  }, audio);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 100);
  assert.ok(progress.length > 2 && progress.every((p, j) => !j || p >= progress[j - 1]));
  return result;
}

async function interfaceTest(page, audio) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const decoder = new OfflineAudioContext(1, 1, 48_000);
    const signal = await decoder.decodeAudioData(bytes.buffer);
    // Remplacer uniquement le périphérique d'entrée. Le traitement audio, la
    // détection de la pause et le worker utilisés sont ceux de l'application.
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      const source = context.createBufferSource();
      source.buffer = signal;
      source.connect(output);
      await context.resume();
      source.start(context.currentTime + 0.6);
      window.novaTestTrack = output.stream.getAudioTracks()[0];
      window.novaTestContext = context;
      return output.stream;
    };
  }, audio);
  const start = Date.now();
  await page.getByRole("button", { name: "Parler", exact: true }).click({ timeout: 10_000 });
  await page.waitForFunction(
    () => {
      const text = document.querySelector('[data-testid="transcript"]')?.textContent?.trim();
      return (
        text ||
        /Impossible de charger Whisper|Transcription indisponible|Je n’ai rien entendu|Aucun mot reconnu/.test(
          document.body.innerText,
        )
      );
    },
    null,
    { timeout: 120_000 },
  );
  const text = await page.getByTestId("transcript").textContent({ timeout: 2_000 });
  const track = await page.evaluate(async () => {
    const state = window.novaTestTrack?.readyState;
    await window.novaTestContext?.close();
    return state;
  });
  assert.equal(track, "ended", "NOVA doit libérer le micro après chaque demande.");
  return { text: text.trim(), parcoursMs: Date.now() - start };
}

const {
  values: { url },
} = parseArgs({ options: { url: { type: "string" } } });
if (url) assert.match(url, /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/);
const samples = phrases.map(synthesize);
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream"] });
let server;
try {
  if (!url) server = await serveWorker();
  const origin = url ? new URL(url).origin : "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({ serviceWorkers: "block" });
  const violations = [];
  const downloads = [];
  await page.context().route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const local = url.origin === origin;
    const weight =
      url.origin === "https://huggingface.co" &&
      /^\/onnx-community\/whisper-base\/resolve\/[0-9a-f]{40}\/(?:onnx\/)?[\w.-]+\.(json|onnx)$/.test(
        url.pathname,
      );
    if (req.method() !== "GET" || req.postData() || url.search || !(local || weight)) {
      violations.push([req.method(), url.origin, url.pathname]);
      return route.abort();
    }
    if (weight) downloads.push(url.pathname);
    return route.continue();
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  page.on("pageerror", (err) => console.error(err.message));
  for (const [i, audio] of samples.entries()) {
    downloads.length = 0;
    if (i === 0) await page.goto(origin);
    else await page.reload();
    const result = await (url ? interfaceTest : workerTest)(page, audio).catch(async (error) => {
      console.error({ violations, page: (await page.locator("body").innerText()).slice(0, 800) });
      throw error;
    });
    console.log({ attendu: phrases[i], ...result, fichiersHF: downloads.length });
    assert.match(result.text, expected[i]);
    assert.deepEqual(violations, []);
    if (i > 0) assert.deepEqual(downloads, [], "Le deuxième worker doit réutiliser le cache.");
  }
} finally {
  await browser.close();
  server?.close();
}
