// Contrôle d'intégration du détecteur avec quatre signaux artificiels.
// Ce test ne mesure pas le taux de reconnaissance de la parole humaine.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream"] });
const url = "http://127.0.0.1:4173";
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const violations = [];
  page.on("pageerror", (error) => console.error(error.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() !== "GET" || new URL(request.url()).origin !== url || request.postData()) {
      violations.push(request.method());
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    window.testTracks = [];
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          const context = new AudioContext();
          const output = context.createMediaStreamDestination();
          const tone = context.createOscillator();
          tone.frequency.value = [330, 800, 1500, 3000][Math.floor(window.testTracks.length / 3)] ?? 330;
          if (window.testTracks.length < 13) tone.connect(output);
          tone.start();
          await context.resume();
          window.testTracks.push({ track: output.stream.getAudioTracks()[0], context });
          return output.stream;
        },
      },
    });
  });
  await page.goto(url, { waitUntil: "networkidle" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Activer la veille").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").check();
  const samples = dialog.getByRole("button", { name: /Enregistrer/ });
  for (let i = 0; i < 4; i++) {
    for (let j = 1; j <= 3; j++) {
      const item = samples.nth(i);
      await item.click();
      await item
        .getByText(`${j}/3`)
        .or(item.filter({ hasText: `${j}/3` }))
        .first()
        .waitFor({ timeout: 15000 })
        .catch(async (error) => {
          console.error(await dialog.innerText());
          throw error;
        });
    }
  }
  await button("Entraîner sur cet appareil").click();
  await dialog.getByText(/profil vocal est prêt/).waitFor({ timeout: 20000 });
  await dialog.getByRole("button", { name: "Activer la veille" }).click();
  await page.getByText("Je t'écoute", { exact: true }).first().waitFor({ timeout: 10000 });
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await button("Micro coupé").waitFor();
  await page.waitForTimeout(500);
  const states = await page.evaluate(async () => {
    const states = window.testTracks.map((item) => item.track.readyState);
    await Promise.all(window.testTracks.map((item) => item.context.close()));
    return states;
  });
  assert.equal(states.length, 14);
  assert.ok(states.every((state) => state === "ended"));
  await page.reload({ waitUntil: "networkidle" });
  await button("Réglages").click();
  await button("Gérer le profil vocal").click();
  await button("Effacer le profil local").click();
  await page.getByRole("dialog").getByRole("checkbox").waitFor();
  assert.deepEqual(violations, []);
  console.log(
    "12 prises, entraînement, réveil, interruption de la dictée et suppression du profil réussis. 14 pistes coupées.",
  );
} finally {
  await browser.close();
}
