// Windows. Exécuter sur une base éphémère neuve pour chaque modèle.
// Le serveur de test sur 4186 doit servir l'export privé et utiliser le vrai Ollama.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import {
  synthesize,
  injectMicrophone,
  checkMicrophoneReleased,
  isWhisperBaseFile,
} from "./synthetic-voice.mjs";

const origin = "http://127.0.0.1:4186";
const password = process.env.NOVA_TEST_PASSWORD_A;
const model = process.env.NOVA_TEST_MODEL ?? "qwen3.5:4b";
assert.ok(password, "Mot de passe éphémère du compte de recette requis.");
assert.ok(["qwen3.5:4b", "qwen3.5:9b"].includes(model));
// La voix de Windows prononce cette phrase clairement. Avec d'autres, Whisper Base confond
// les homophones (« payer » et « payée ») : la précision se mesure avec de vraies voix (R28).
const audio = synthesize("Ajoute la tâche laver la voiture.");
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream"] });
try {
  const page = await browser.newPage({ serviceWorkers: "block", locale: "fr-CA" });
  const blocked = [];
  const commands = [];
  let downloads = 0;
  await page.context().route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const local = url.origin === origin;
    if (request.method() === "GET" && !request.postData()) {
      if (local) return route.continue();
      if (!url.search && isWhisperBaseFile(url)) {
        downloads++;
        return route.continue();
      }
    }
    if (local && request.method() === "POST" && !url.search) {
      if (
        ["/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/context", "/api/v1/model"].includes(
          url.pathname,
        )
      )
        return route.continue();
      if (
        url.pathname === "/api/v1/commands" &&
        request.headers()["content-type"]?.startsWith("application/json")
      ) {
        const body = request.postDataJSON();
        if (
          Object.keys(body).sort().join() === "mode,model,request_id,text" &&
          body.mode === "local" &&
          body.model === model &&
          typeof body.text === "string" &&
          body.text.length <= 2000
        ) {
          commands.push(body.text);
          return route.continue();
        }
      }
    }
    blocked.push(request.method() + " " + url.origin + url.pathname);
    return route.abort();
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const result = async (start, timeout) => {
    const [response] = await Promise.all([
      page.waitForResponse(origin + "/api/v1/commands", { timeout }),
      start(),
    ]);
    assert.equal(response.status(), 200);
    const reply = await response.json();
    assert.equal(reply.model, model);
    assert.equal(reply.decision, "executer", reply.message);
    assert.doesNotMatch(JSON.stringify(reply), /localhost|127\.0\.0\.1|1143[45]/i);
    return reply.duration_ms;
  };
  await page.goto(origin + "/espace/?vue=notes");
  await page.getByLabel("Courriel", { exact: true }).fill("a@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await button("Se connecter").click();
  await button("Réglages vocaux").click();
  const selector = page.getByRole("combobox", { name: "Modèle local" });
  if ((await selector.inputValue()) !== model) await selector.selectOption(model);
  await button("Fermer").click();
  const text = "Crée la tâche Essai local et ouvre mes tâches";
  const input = page.getByRole("textbox", { name: "Écris ta demande" });
  await input.fill(text);
  const texteMs = await result(() => input.press("Enter"), 30_000);
  await expect(button(/^Terminer Essai local[.!]?$/i)).toBeVisible();

  await injectMicrophone(page, audio);
  const voixMs = await result(() => button("Parler").click(), 300_000);
  await checkMicrophoneReleased(page);
  const transcript = (await page.getByTestId("transcript").innerText()).trim();
  assert.match(transcript, /laver la voiture/iu);
  assert.deepEqual(commands, [text, transcript]);
  const voiceTask = button(/^Terminer laver la voiture[.!]?$/i);
  await expect(voiceTask).toBeVisible();
  await page.reload();
  await expect(voiceTask).toBeVisible();
  await expect(button(/^Terminer Essai local[.!]?$/i)).toBeVisible();
  await button("Se déconnecter").click();
  await expect(button("Se connecter")).toBeVisible();
  assert.ok(downloads > 0, "Le navigateur neuf doit charger Whisper Base.");
  assert.deepEqual(blocked, []);
  console.log({
    model,
    texteMs,
    voixMs,
    transcript,
    fichiersWhisperBase: downloads,
    tâchesVérifiées: 2,
  });
} finally {
  await browser.close();
}
