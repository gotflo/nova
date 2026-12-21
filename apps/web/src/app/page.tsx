"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CircleHelp,
  CircleUserRound,
  Download,
  Menu,
  MicOff,
  Moon,
  Settings2,
  Sun,
  X,
} from "lucide-react";
import Link from "next/link";
import type { Section } from "@nova/contracts";
import { accessMode } from "@/auth/client";
import { Checklist, DaySheet, hour, Ledger, money, Timeline } from "@/components/day-sheet";
import { sectionIcons } from "@/components/icons";
import { Modal } from "@/components/modal";
import { NoteList } from "@/components/notes";
import { Profile } from "@/components/profile";
import { Greeting, Shell, useNow } from "@/components/shell";
import { saveTheme, useDark } from "@/components/theme";
import { typeset } from "@/components/typeset";
import { called, MicState, VoicePanel, type Node } from "@/components/voice-panel";
import { VoiceSettings } from "@/components/voice-settings";
import { previewCommand, titles, type Preview } from "@/demo/commands";
import { notes, sample } from "@/demo/sample";
import { localFrenchVoice, VoiceSession } from "@/voice/session";
import type { Phrase } from "@/voice/wake";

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
  ms === undefined ? "à mesurer" : (ms / 1000).toLocaleString("fr-CA") + " s";

export default function Home() {
  const now = useNow();
  const [result, setResult] = useState<Preview>();
  const [dialog, setDialog] = useState<Panel>();
  const dark = useDark();
  const [online, setOnline] = useState(true);
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt>();
  const [profile, setProfile] = useState(false);
  const [phrase, setPhrase] = useState<Phrase>("nova");
  const [read, setRead] = useState(false);
  const [voiceName, setVoiceName] = useState("");
  const [tasks, setTasks] = useState(sample.tasks);

  function receive(text: string) {
    const preview = previewCommand(text);
    setResult(preview);
    setDialog(preview?.target === "today" ? undefined : preview?.target);
    return preview?.feedback ?? "Demande trop longue. Réessaie.";
  }
  const [session] = useState(() => new VoiceSession(receive));
  const audio = useSyncExternalStore(session.subscribe, session.get, session.get);
  const { stage, notice } = audio;
  const recording = stage !== "off" && stage !== "standby";
  const listening = stage === "listening";
  const awake = stage === "standby" || listening;

  useEffect(() => {
    function refresh() {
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
    function onInstall(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    }
    function completed() {
      setInstalled(true);
      setPrompt(undefined);
    }
    function init() {
      refresh();
      voices();
      void session.detector.hasProfile().then(setProfile);
    }
    const timer = window.setTimeout(init, 0);
    window.addEventListener("pagehide", hide);
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("appinstalled", completed);
    window.speechSynthesis?.addEventListener("voiceschanged", voices);
    return () => {
      window.clearTimeout(timer);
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
    setDialog(undefined);
    receive(text);
  }
  function toggle(id: string) {
    setTasks((items) => items.map((task) => (task.id === id ? { ...task, done: !task.done } : task)));
  }
  function activate() {
    if (!profile) return open("wake");
    setDialog(undefined);
    setResult(undefined);
    void session.enableStandby();
  }
  function talk() {
    if (listening) return session.stopRecording();
    if (recording) return session.cancel();
    setResult(undefined);
    void session.listen();
  }

  const minutes = now && now.getHours() * 60 + now.getMinutes();
  const next = sample.events.find((event) => minutes === undefined || event.start > minutes);
  const left = tasks.filter((task) => !task.done).length;
  const nodes: Node[] = [
    { key: "tasks", detail: left ? left + " à faire" : "tout est fait" },
    { key: "events", detail: next ? "à " + hour(next.start) : "journée finie" },
    { key: "notes", detail: notes.length + " notes" },
    { key: "expenses", detail: money(sample.total) },
  ];

  const navigation = (
    <>
      <nav aria-label="Rubriques">
        {(Object.keys(titles) as Section[]).map((key) => {
          const Icon = sectionIcons[key];
          const current = dialog === key || (key === "today" && (!dialog || dialog === "menu"));
          return (
            <button key={key} aria-current={current ? "page" : undefined} onClick={() => open(key)}>
              <Icon />
              {titles[key]}
            </button>
          );
        })}
      </nav>
      <nav className="tools" aria-label="Assistant">
        {accessMode !== "disabled" && (
          <Link href="/espace/" prefetch={false} onClick={() => session.dispose()}>
            <CircleUserRound size={21} />
            {accessMode === "private" ? "Mon espace" : "Espace démo"}
          </Link>
        )}
        <button onClick={() => open("settings")}>
          <Settings2 size={21} />
          Réglages
        </button>
        <button onClick={() => open("help")}>
          <CircleHelp size={21} />
          Aide
        </button>
      </nav>
      <div className="side-end">
        <button className="install" onClick={() => open("install")}>
          <Download size={18} />
          {installed ? "NOVA installée" : "Installer NOVA"}
        </button>
        <p>Ta voix reste sur cet appareil.</p>
      </div>
    </>
  );
  const dayTheme = (
    <button
      className="circle theme"
      aria-label={dark ? "Mode clair" : "Mode sombre"}
      onClick={() => saveTheme(!dark)}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );

  function detail(section: Section) {
    switch (section) {
      case "tasks":
        return <Checklist tasks={tasks} toggle={toggle} />;
      case "events":
        return <Timeline events={sample.events} now={minutes} />;
      case "notes":
        return <NoteList notes={notes} />;
      default:
        return <Ledger expenses={sample.expenses} total={sample.total} />;
    }
  }

  const overlay = dialog && (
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
              <h3>iPhone</h3>
              <p>
                Dans Safari, touche Partager, puis « Sur l'écran d'accueil ». Active « Ouvrir comme app
                web » si c'est proposé.
              </p>
              <h3>Android</h3>
              <p>Dans le menu de Chrome, choisis « Ajouter à l'écran d'accueil », puis « Installer ».</p>
              <h3>Ordinateur</h3>
              <p>
                Dans Chrome ou Edge, utilise l'icône d'installation de la barre d'adresse, si elle est
                disponible.
              </p>
            </>
          )}
          <small>
            Le micro reste coupé à l'ouverture. Utilise une connexion sécurisée pour activer la voix.
          </small>
        </>
      ) : dialog === "help" ? (
        <>
          <p>
            Touche « Parler », dis une phrase, puis fais une pause. Tu peux aussi écrire ta demande au
            clavier.
          </p>
          <p>Essaie une de ces commandes sur les données d'exemple.</p>
          <div className="examples">
            {prompts.map((text) => (
              <button className="secondary" disabled={!online} onClick={() => submit(text)} key={text}>
                {text}
              </button>
            ))}
          </div>
          <p>
            Cette page reconnaît quelques exemples, sans rien enregistrer. Whisper télécharge environ 102
            Mo au premier usage vocal.
          </p>
          <button className="link" disabled={!online} onClick={() => open("wake")}>
            Configurer le mot d'activation
          </button>
        </>
      ) : dialog === "settings" ? (
        <>
          <h3>Voix et confidentialité</h3>
          <p>
            Whisper Base transcrit ta voix en français sur cet appareil. Seuls les fichiers du modèle
            sont téléchargés depuis Hugging Face.
          </p>
          <VoiceSettings
            online={online}
            ready={audio.ready}
            prepare={() => {
              setDialog(undefined);
              void session.prepare();
            }}
            voiceName={voiceName}
            read={read}
            setRead={(enabled) => {
              session.setReading(enabled);
              setRead(enabled);
            }}
            phrase={phrase}
            setPhrase={(next) => {
              session.setPhrase(next);
              setPhrase(next);
            }}
            profile={profile}
            wake={() => open("wake")}
          />
          <h3>Dernier essai sur cet appareil</h3>
          <p>
            Chargement du modèle : {prettyTime(audio.loadMs)}
            <br />
            Transcription : {prettyTime(audio.transcriptMs)}
          </p>
          <small>
            Les modèles de compréhension ne sont pas connectés à cette page. Aucun appel facturable.
          </small>
        </>
      ) : (
        <>
          {detail(dialog)}
          <small>Données d'exemple. Les changements s'effacent à l'actualisation.</small>
          {stage !== "off" && (
            <button className="secondary" onClick={() => session.cancel()}>
              <MicOff size={17} /> Couper la voix et le micro
            </button>
          )}
        </>
      )}
    </Modal>
  );

  return (
    <Shell
      theme={dark ? "dark" : "light"}
      now={now}
      skip="Aller à la commande"
      overlay={overlay}
      rail={navigation}
      bar={[
        <button key="menu" className="circle" onClick={() => open("menu")} aria-label="Menu">
          <Menu size={22} />
        </button>,
        dayTheme,
      ]}
    >
      <header>
        <Greeting now={now} />
        <div className="head-tools">
          <MicState stage={stage} cancel={() => session.cancel()} />
          {dayTheme}
        </div>
      </header>
      {!online && (
        <p role="alert" className="offline">
          Tu es hors ligne. Le micro et les demandes sont suspendus. Rien ne sera rejoué au retour.
        </p>
      )}
      <VoicePanel
        stage={stage}
        level={audio.level}
        progress={audio.progress}
        phrase={phrase}
        online={online}
        nodes={nodes}
        target={result?.target}
        go={open}
        talk={talk}
        standby={() => (awake ? session.cancel() : activate())}
        send={submit}
      >
        <div aria-live="polite">
          {notice && (
            <div className="reply">
              <p>{notice}</p>
              <button aria-label="Fermer le message" onClick={() => session.cancel()}>
                <X size={19} />
              </button>
            </div>
          )}
          {result && (
            <div className="reply">
              <div>
                <q data-testid="transcript">{typeset(result.text)}</q>
                <p>{typeset(result.feedback)}</p>
              </div>
              <button aria-label="Effacer le résultat" onClick={() => setResult(undefined)}>
                <X size={19} />
              </button>
            </div>
          )}
        </div>
        {!notice && !result && (
          <p>
            {typeset(
              stage === "loading"
                ? "Premier chargement, environ 102 Mo. Ensuite, tout reste sur ton appareil."
                : stage === "standby"
                  ? `Le micro attend seulement « ${called(phrase)} ». Tu peux le couper à tout moment.`
                  : "Dis « Ouvre mes notes », comme tu le dirais à quelqu'un. NOVA t'amène au bon endroit.",
            )}
          </p>
        )}
      </VoicePanel>
      <div className="sheet">
        <DaySheet
          day={{ ...sample, tasks }}
          now={minutes}
          caption="Données d'exemple"
          open={open}
          toggle={toggle}
        />
        <footer>La transcription se fait sur cet appareil. Aucun son n'est envoyé.</footer>
      </div>
    </Shell>
  );
}
