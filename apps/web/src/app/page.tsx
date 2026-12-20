"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ArrowUp,
  AudioLines,
  CalendarDays,
  CircleUserRound,
  CheckSquare,
  CircleHelp,
  Download,
  House,
  Keyboard,
  LoaderCircle,
  LockKeyhole,
  Menu,
  Mic,
  MicOff,
  Moon,
  NotebookText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Section } from "@nova/contracts";
import { titles, previewCommand, type Preview } from "@/demo/commands";
import { Orb, Wave } from "@/components/orb";
import { Summary, SampleContent } from "@/components/preview";
import { Modal } from "@/components/modal";
import { Profile } from "@/components/profile";
import { VoiceSession, localFrenchVoice } from "@/voice/session";
import { accessMode } from "@/auth/client";
import Link from "next/link";

const nav: [Section, LucideIcon][] = [
  ["today", House],
  ["tasks", CheckSquare],
  ["events", CalendarDays],
  ["notes", NotebookText],
  ["expenses", Wallet],
];
const panels = {
  ...titles,
  install: "Installer NOVA",
  menu: "Menu",
  settings: "Réglages",
  wake: "Réveil vocal",
  help: "Essayer NOVA",
};
type Panel = keyof typeof panels;
type InstallPrompt = Event & { prompt: () => Promise<unknown> };
const prompts = ["Ouvre mes notes", "Douze dollars et cinquante sous", "Demain à dix-huit heures"];
const prettyTime = (ms?: number) =>
  ms === undefined ? "À mesurer" : (ms / 1000).toLocaleString("fr-CA") + " s";

export default function Home() {
  const [result, setResult] = useState<Preview>();
  const [typed, setTyped] = useState("");
  const [dialog, setDialog] = useState<Panel>();
  const [dark, setDark] = useState(false);
  const [online, setOnline] = useState(true);
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt>();
  const [date, setDate] = useState("");
  const [profile, setProfile] = useState(false);
  const [phrase, setPhrase] = useState<"nova" | "ok-nova">("nova");
  const [read, setRead] = useState(false);
  const [voiceName, setVoiceName] = useState("");
  const [done, setDone] = useState([false, false, true]);

  function receive(text: string) {
    const preview = previewCommand(text);
    setResult(preview);
    setDialog(preview?.target === "today" ? undefined : preview?.target);
    return preview?.feedback ?? "Demande trop longue. Réessaie.";
  }
  const [session] = useState(() => new VoiceSession(receive));
  const audio = useSyncExternalStore(session.subscribe, session.get, session.get);
  const { stage, notice, level, progress } = audio;
  const busy = stage !== "off" && stage !== "standby";
  const listening = stage === "listening";
  const active = stage === "standby" || listening;
  const labels = {
    off: "Micro coupé",
    standby: "En veille",
    starting: "Activation…",
    listening: "Je t’écoute",
    loading: "Micro coupé",
    transcribing: "Micro coupé",
    speaking: "Lecture en cours",
  };

  useEffect(() => {
    function refresh() {
      const now = new Date().toLocaleDateString("fr-CA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      setDate(now.charAt(0).toUpperCase() + now.slice(1));
      setOnline(navigator.onLine);
      setInstalled(
        window.matchMedia("(display-mode: standalone)").matches ||
          Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
      );
    }
    function voices() {
      setVoiceName(localFrenchVoice()?.name ?? "");
    }
    function hide() {
      session.cancel();
      setDialog((current) => (current === "wake" ? undefined : current));
    }
    function visible() {
      if (document.hidden) hide();
      else refresh();
    }
    function disconnected() {
      hide();
      setOnline(false);
    }
    function onInstall(e: Event) {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    }
    function completed() {
      setInstalled(true);
      setPrompt(undefined);
    }
    function init() {
      refresh();
      voices();
      try {
        setDark(localStorage.getItem("nova-theme") === "dark");
      } catch {
        /* stockage facultatif */
      }
      void session.detector.hasProfile().then(setProfile);
    }
    const timer = window.setTimeout(init, 0);
    const clock = window.setInterval(refresh, 60_000);
    window.addEventListener("pagehide", hide);
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("appinstalled", completed);
    window.speechSynthesis?.addEventListener("voiceschanged", voices);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        /* accès hors ligne indisponible */
      });
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(clock);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("appinstalled", completed);
      window.speechSynthesis?.removeEventListener("voiceschanged", voices);
      session.dispose();
    };
  }, [session]);

  function open(panel: Panel) {
    session.cancel();
    setDialog(panel === "today" ? undefined : panel);
    if (panel === "today") window.scrollTo(0, 0);
  }
  function submit(text: string) {
    if (!navigator.onLine || !text.trim()) return;
    session.cancel();
    setTyped("");
    setDialog(undefined);
    receive(text);
  }
  function toggle(i: number) {
    setDone((items) => items.map((v, j) => (i === j ? !v : v)));
  }
  function toggleTheme() {
    setDark(!dark);
    try {
      localStorage.setItem("nova-theme", dark ? "light" : "dark");
    } catch {
      /* privé */
    }
  }
  function activate() {
    if (!profile) return open("wake");
    setDialog(undefined);
    setResult(undefined);
    void session.enableStandby();
  }
  function talk() {
    if (listening) return session.stopRecording();
    if (busy) return session.cancel();
    setResult(undefined);
    void session.listen();
  }

  const navigation = (
    <>
      <nav aria-label="Rubriques">
        {nav.map(([key, Icon]) => (
          <button
            key={key}
            aria-current={
              dialog === key || (key === "today" && (!dialog || dialog === "menu")) ? "page" : undefined
            }
            onClick={() => open(key)}
          >
            <Icon />
            {titles[key]}
          </button>
        ))}
      </nav>
      <nav className="tools" aria-label="Assistant">
        {accessMode !== "disabled" && (
          <Link href="/espace/" prefetch={false} onClick={() => session.dispose()}>
            <CircleUserRound size={20} />
            {accessMode === "private" ? "Mon espace" : "Espace démo"}
          </Link>
        )}
        <button onClick={() => open("settings")}>
          <Settings2 />
          Réglages
        </button>
        <button onClick={() => open("help")}>
          <CircleHelp />
          Aide
        </button>
      </nav>
      <div className="side-end">
        <button className="install" onClick={() => open("install")}>
          <Download size={18} />
          {installed ? "NOVA installée" : "Installer NOVA"}
        </button>
        <div className="local">
          <ShieldCheck size={16} /> Traitement local
        </div>
      </div>
    </>
  );

  const mic = (
    <button
      className="micro-state"
      data-active={active}
      disabled={stage === "off"}
      onClick={() => session.cancel()}
      aria-label={stage === "off" ? "Micro coupé" : "Interrompre la session"}
    >
      {active ? <Mic size={16} /> : <MicOff size={16} />} <span role="status">{labels[stage]}</span>
    </button>
  );
  const dayTheme = (
    <button className="circle" aria-label={dark ? "Mode clair" : "Mode sombre"} onClick={toggleTheme}>
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
  const logo = (
    <div className="brand">
      <Wave small />
      NOVA
    </div>
  );

  return (
    <div className="app" data-theme={dark ? "dark" : "light"}>
      <a className="skip" href="#main">
        Aller à la commande
      </a>
      <aside>
        {logo}
        {navigation}
      </aside>
      <div className="mobile-bar">
        <button className="circle" onClick={() => open("menu")} aria-label="Menu">
          <Menu size={22} />
        </button>
        {logo}
        {dayTheme}
      </div>
      <main id="main">
        <header>
          <div>
            <h1>Aujourd’hui</h1>
            <p>{date}</p>
          </div>
          <div className="head-tools">
            {mic}
            {dayTheme}
          </div>
        </header>
        {!online && (
          <p role="alert" className="offline">
            Tu es hors ligne. Le micro et les demandes sont suspendus. Aucune reprise automatique.
          </p>
        )}
        <section className="hero" aria-label="Assistant vocal">
          <Orb stage={stage} level={level} />
          <div className="intro">
            <div className="eyebrow">
              <Sparkles size={17} />
              Assistant vocal
            </div>
            <h2>
              {stage === "off" ? (
                <>
                  Que puis-je faire
                  <br />
                  <em>pour toi ?</em>
                </>
              ) : stage === "standby" ? (
                <>
                  En veille.
                  <br />
                  <em>Dis « {phrase === "nova" ? "Nova" : "OK Nova"} ».</em>
                </>
              ) : stage === "loading" ? (
                <>
                  Préparation de
                  <br />
                  <em>Whisper · {progress} %</em>
                </>
              ) : stage === "starting" ? (
                <>
                  Activation
                  <br />
                  <em>du micro…</em>
                </>
              ) : listening ? (
                <>
                  Je t’écoute.
                  <br />
                  <em>Parle maintenant.</em>
                </>
              ) : stage === "speaking" ? (
                <>
                  Lecture
                  <br />
                  <em>en cours…</em>
                </>
              ) : (
                <>
                  Je vérifie
                  <br />
                  <em>ta demande…</em>
                </>
              )}
            </h2>
            <div className="actions">
              <button className="primary" onClick={talk} disabled={!online}>
                {listening ? (
                  <Square fill="currentColor" size={15} />
                ) : busy ? (
                  <X size={18} />
                ) : (
                  <Mic size={19} />
                )}
                {listening
                  ? "Terminer"
                  : stage === "speaking"
                    ? "Arrêter la voix"
                    : busy
                      ? "Annuler"
                      : "Parler"}
              </button>
              {busy &&
                stage !== "starting" &&
                stage !== "loading" &&
                stage !== "speaking" &&
                !listening && <LoaderCircle size={21} className="loading" />}
              {(!busy || listening) && (
                <button
                  disabled={!online}
                  className="secondary"
                  onClick={() => (active ? session.cancel() : activate())}
                >
                  {active ? <MicOff size={18} /> : <AudioLines size={18} />}
                  {active ? "Couper le micro" : "Activer la veille"}
                </button>
              )}
              {stage === "loading" && (
                <span className="loading-note">
                  Premier chargement
                  <br />
                  environ 102 Mo
                </span>
              )}
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(typed);
            }}
          >
            <Keyboard size={21} />
            <input
              aria-label="Écris ta demande"
              value={typed}
              disabled={!online}
              onChange={(e) => setTyped(e.target.value)}
              maxLength={2000}
              placeholder="Écris ta demande…"
              autoComplete="off"
            />
            <button type="submit" aria-label="Envoyer la demande" disabled={!typed.trim() || !online}>
              <ArrowUp size={21} />
            </button>
          </form>
          {stage === "loading" && (
            <progress max={100} value={progress} aria-label="Chargement de Whisper" />
          )}
        </section>
        <div aria-live="polite">
          {notice && (
            <div className="response">
              <p>{notice}</p>
              <button aria-label="Fermer le message" onClick={() => session.cancel()}>
                <X size={19} />
              </button>
            </div>
          )}
          {result && (
            <div className="response">
              <div>
                <strong>
                  « <span data-testid="transcript">{result.text}</span> »
                </strong>
                <p>{result.feedback}</p>
              </div>
              <button aria-label="Effacer le résultat" onClick={() => setResult(undefined)}>
                <X size={19} />
              </button>
            </div>
          )}
        </div>
        <Summary done={done} toggle={toggle} open={open} />
        <footer>
          <LockKeyhole size={14} />
          Transcription sur cet appareil
        </footer>
      </main>
      {dialog && (
        <Modal
          key={dialog}
          title={panels[dialog]}
          close={() => setDialog(undefined)}
          drawer={dialog === "menu"}
        >
          {dialog === "menu" ? (
            navigation
          ) : dialog === "wake" ? (
            <Profile ready={profile} onChange={setProfile} onActivate={activate} />
          ) : dialog === "install" ? (
            <>
              {installed ? (
                <p>NOVA est déjà ouverte en mode application.</p>
              ) : (
                <>
                  {prompt && (
                    <button
                      className="primary"
                      onClick={async () => {
                        await prompt.prompt();
                        setPrompt(undefined);
                      }}
                    >
                      Installer sur cet appareil
                    </button>
                  )}
                  <p>
                    <b>iPhone</b>
                    <br />
                    Dans Safari, touche Partager, puis « Sur l’écran d’accueil ». Active « Ouvrir comme
                    app web » si proposé.
                  </p>
                  <p>
                    <b>Android</b>
                    <br />
                    Dans le menu de Chrome, choisis « Ajouter à l’écran d’accueil » puis « Installer ».
                  </p>
                  <p>
                    <b>Ordinateur</b>
                    <br />
                    Dans Chrome ou Edge, utilise l’icône d’installation dans la barre d’adresse, si elle
                    est disponible.
                  </p>
                </>
              )}
              <small>
                Le micro reste coupé à l’ouverture. Utilise une connexion sécurisée pour activer la voix.
              </small>
            </>
          ) : dialog === "help" ? (
            <>
              <p>
                Touche « Parler », dicte une phrase et marque une pause. Tu peux aussi saisir ta demande
                au clavier.
              </p>
              <p>Essaie une de ces commandes sur les données d’exemple.</p>
              <div className="examples">
                {prompts.map((p) => (
                  <button className="secondary" disabled={!online} onClick={() => submit(p)} key={p}>
                    {p}
                  </button>
                ))}
              </div>
              <p>
                Cette première version transcrit et reconnaît quelques exemples locaux. Les modifications
                restent temporaires. Whisper télécharge environ 102 Mo au premier usage vocal.
              </p>
              <button className="link" disabled={!online} onClick={() => open("wake")}>
                Configurer le mot d’activation
              </button>
            </>
          ) : dialog === "settings" ? (
            <>
              <h3>Voix et confidentialité</h3>
              <p>
                Transcription locale en français avec Whisper Base. Seuls les fichiers du modèle sont
                téléchargés depuis Hugging Face. Aucun audio ne quitte l’appareil.
              </p>
              <button
                className="secondary"
                disabled={!online || audio.ready}
                onClick={() => {
                  setDialog(undefined);
                  void session.prepare();
                }}
              >
                {audio.ready ? "Whisper est prêt" : "Préparer Whisper · environ 102 Mo"}
              </button>
              <label className="checkline">
                <input
                  type="checkbox"
                  disabled={!voiceName}
                  checked={read && !!voiceName}
                  onChange={(e) => {
                    session.setReading(e.target.checked);
                    setRead(e.target.checked);
                  }}
                />
                <span>
                  Lire les réponses vocales
                  <br />
                  <small>{voiceName || "Aucune voix française locale détectée"}</small>
                </span>
              </label>
              <label className="choice">
                Mot d’activation
                <select
                  value={phrase}
                  onChange={(e) => {
                    const next = e.target.value === "nova" ? "nova" : "ok-nova";
                    session.setPhrase(next);
                    setPhrase(next);
                  }}
                >
                  <option value="nova">Nova</option>
                  <option value="ok-nova">OK Nova</option>
                </select>
              </label>
              <button className="link" disabled={!online} onClick={() => open("wake")}>
                {profile ? "Gérer le profil vocal" : "Configurer le réveil vocal"}
              </button>
              <h3>Dernier essai sur cet appareil</h3>
              <p>
                Chargement du modèle · {prettyTime(audio.loadMs)}
                <br />
                Transcription · {prettyTime(audio.transcriptMs)}
              </p>
              <small>
                Les modèles de compréhension ne sont pas connectés dans cette version. Aucun appel
                facturable.
              </small>
            </>
          ) : (
            <>
              <p>Aperçu avec des données d’exemple. Les changements sont effacés à l’actualisation.</p>
              <SampleContent section={dialog} done={done} toggle={toggle} detail />
              {stage !== "off" && (
                <>
                  <p role="status">{labels[stage]}</p>
                  <button className="secondary" onClick={() => session.cancel()}>
                    <MicOff size={17} /> Couper la voix et le micro
                  </button>
                </>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
