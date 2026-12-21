import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Tests Windows. La synthèse SAPI et le flux du micro restent en mémoire.
export function synthesize(phrase) {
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

export async function injectMicrophone(page, audio) {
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
}

export async function checkMicrophoneReleased(page) {
  const track = await page.evaluate(async () => {
    const state = window.novaTestTrack?.readyState;
    await window.novaTestContext?.close();
    return state;
  });
  assert.equal(track, "ended", "NOVA doit libérer le micro après chaque demande.");
}

export function isWhisperBaseFile(url) {
  return (
    url.origin === "https://huggingface.co" &&
    /^\/onnx-community\/whisper-base\/resolve\/[0-9a-f]{40}\/(?:onnx\/)?[\w.-]+\.(json|onnx)$/.test(
      url.pathname,
    )
  );
}
