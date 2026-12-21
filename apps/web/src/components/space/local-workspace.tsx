import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Moon, Settings2, Sun } from "lucide-react";
import type { Section } from "@nova/contracts";
import { getItem, type Reply, type Space } from "@/auth/client";
import { DaySheet, hour, money, type Spending } from "@/components/day-sheet";
import { Modal } from "@/components/modal";
import { Profile } from "@/components/profile";
import { Greeting, Shell, useNow } from "@/components/shell";
import { typeset } from "@/components/typeset";
import { called, MicState, VoicePanel, type Node } from "@/components/voice-panel";
import { VoiceSettings } from "@/components/voice-settings";
import { titles } from "@/demo/commands";
import { localFrenchVoice } from "@/voice/session";
import type { Phrase } from "@/voice/wake";
import { Agenda, toEntry } from "./agenda";
import { inEastern, spanOf, type Span } from "./dates";
import {
  Editor,
  eventDraft,
  expenseDraft,
  noteDraft,
  renew,
  resume,
  taskDraft,
  type Draft,
} from "./editor";
import { Expenses } from "./expenses";
import { MenuButton, pushView, SpaceNav, viewFrom } from "./frame";
import { useKept } from "./keep";
import { Notes } from "./notes";
import styles from "./space.module.css";
import { dueLabel, sortTasks, Tasks } from "./tasks";
import { useAssistant } from "./use-assistant";

const sections = ["today", "tasks", "events", "notes", "expenses"] as const;

// Une phrase à essayer dans chaque rubrique.
const hints: Record<Section, string> = {
  today: "Dis « Crée la tâche acheter du pain », ou demande à voir une rubrique.",
  tasks: "Dis « Crée la tâche appeler Marc pour demain ».",
  events: "Dis « Planifie un café avec Léa demain à 14 h ».",
  notes: "Dis « Prends une note, la clé est chez Marc ».",
  expenses: "Dis « J'ai payé 12,50 $ pour le taxi », ou « Combien j'ai dépensé cette semaine ? ».",
};
const byHand: Record<Section, [Draft["kind"], string]> = {
  today: ["task", "Saisir une tâche à la main"],
  tasks: ["task", "Saisir une tâche à la main"],
  events: ["event", "Saisir un rendez-vous à la main"],
  notes: ["note", "Écrire une note à la main"],
  expenses: ["expense", "Saisir une dépense à la main"],
};

type Panel = "menu" | "voice" | "wake";
const same = (a: Span, b: Span) => a.from === b.from && a.until === b.until;

export function LocalWorkspace({
  space,
  dark,
  refresh,
  signOut,
}: {
  space: Space;
  dark: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}) {
  const now = useNow();
  const today = space.day.date;
  const [view, setView] = useState<Section>(() => viewFrom(sections));
  const [panel, setPanel] = useState<Panel>();
  const [draft, setDraft] = useKept<Draft | undefined>("draft", undefined);
  /** Une saisie fermée sans être enregistrée, au cas où ce serait par erreur. */
  const [aside, setAside] = useKept<Draft | undefined>("aside", undefined);
  const [agendaAt, setAgendaAt] = useKept<Span | undefined>("agenda", undefined);
  const [spendingAt, setSpendingAt] = useKept<Span | undefined>("spending", undefined);
  const [query, setQuery] = useKept("query", "");
  const [scroll, setScroll] = useKept("scroll", 0);
  const typed = useKept("typed", "");
  const [profile, setProfile] = useState(false);
  const [read, setRead] = useKept("read", false);
  const [voiceName, setVoiceName] = useState("");
  const [phrase, setPhrase] = useKept<Phrase>("phrase", "nova");
  const close = () => setPanel(undefined);

  // Sans choix de ta part, l'agenda suit la journée et les dépenses suivent le mois.
  const usual = { events: spanOf("day", today), expenses: spanOf("month", today) };
  const agenda = agendaAt ?? usual.events;
  const spending = spendingAt ?? usual.expenses;
  // Une réponse tardive ne ramène jamais en arrière quelqu'un qui a déjà changé de page.
  const moves = useRef(0);
  const answer = useRef<HTMLDivElement>(null);
  /** Ces boutons disparaissent une fois touchés : le focus va à la réponse, pas en haut. */
  function settle(work: () => Promise<unknown>) {
    answer.current?.focus();
    void work();
  }
  function setAgenda(span: Span) {
    moves.current++;
    setAgendaAt(same(span, usual.events) ? undefined : span);
  }
  function setSpending(span: Span) {
    moves.current++;
    setSpendingAt(same(span, usual.expenses) ? undefined : span);
  }

  function show(next: Section) {
    moves.current++;
    if (next !== viewFrom(sections)) pushView(next);
    setView(next);
    window.scrollTo(0, 0);
  }
  /** La feuille s'ouvre là où la réponse se lit : le bon jour, la bonne recherche. */
  function follow() {
    const start = moves.current;
    return ({ target, period, search }: Reply) => {
      if (moves.current !== start) return;
      const place = (section: "events" | "expenses") => (current: Span | undefined) => {
        if (period?.of !== section) return target === section ? undefined : current;
        const { from, until } = period;
        const shown = current ?? usual[section];
        // Une ligne ajoutée au mois affiché n'oblige pas à quitter ce mois.
        if (!target && shown.from <= from && until <= shown.until) return current;
        return same(period, usual[section]) ? undefined : { from, until };
      };
      setAgendaAt(place("events"));
      setSpendingAt(place("expenses"));
      if (target === "notes") setQuery(search ?? "");
      if (target) show(target);
    };
  }
  const assistant = useAssistant(refresh, follow);
  const { voice, online, busy, loading, model, transcript, reply, form, clear } = assistant;
  const audio = useSyncExternalStore(voice.subscribe, voice.get, voice.get);
  const { stage, notice } = audio;
  const listening = stage === "listening";
  const recording = stage !== "off" && stage !== "standby";
  const confirmation = reply?.confirmation;

  // L'onglet caché a tout retiré de la page : on revient là où on était.
  useLayoutEffect(() => {
    window.scrollTo(0, scroll);
    return () => setScroll(window.scrollY);
    // Seuls l'arrivée et le départ comptent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    voice.setPhrase(phrase);
    voice.setReading(read);
  }, [voice, phrase, read]);

  useEffect(() => {
    function back() {
      moves.current++;
      clear();
      setView(viewFrom(sections));
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
    // Seul le montage compte : clear n'utilise que des fonctions d'état stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function voices() {
      setVoiceName(localFrenchVoice()?.name ?? "");
    }
    const timer = window.setTimeout(voices, 0);
    void voice.detector.hasProfile().then(setProfile);
    window.speechSynthesis?.addEventListener("voiceschanged", voices);
    return () => {
      window.clearTimeout(timer);
      window.speechSynthesis?.removeEventListener("voiceschanged", voices);
    };
  }, [voice]);

  function choose(next: Section) {
    clear();
    close();
    show(next);
  }
  function open(next: Draft) {
    voice.cancel();
    clear();
    setAside(undefined);
    setDraft(next);
  }
  function start(kind: Draft["kind"]) {
    switch (kind) {
      case "task":
        return open(taskDraft());
      case "note":
        return open(noteDraft());
      case "expense":
        return open(expenseDraft(today));
      case "event":
        // Le jour affiché est sans doute celui du rendez-vous, sauf s'il est passé.
        return open(eventDraft(agenda.from > today ? agenda.from : today));
    }
  }
  function leave() {
    clear();
    setDraft(undefined);
    setAside(draft?.touched ? draft : undefined);
  }
  async function save(sent: Draft, action: Parameters<typeof assistant.act>[0]) {
    const { key, request, kind, item } = sent;
    const result = await assistant.act(action, key, request);
    if (!result) return;
    /** Une autre fiche a pu être ouverte pendant l'enregistrement. */
    const change = (next: (current: Draft) => Draft | undefined) => {
      const only = (current: Draft | undefined) => (current?.key === key ? next(current) : current);
      setDraft(only);
      setAside(only);
    };
    const { reply: answer, status } = result;
    if (answer && answer.decision !== "preciser") return change(() => undefined);
    // Sans réponse, la fiche est peut-être enregistrée : le même identifiant évite un doublon.
    if (!answer && (status === undefined || status >= 500)) return;
    if (status !== 409 || !item) return change(renew);
    try {
      const current = await getItem(kind, item.id);
      change((mine) => resume(mine, current));
      clear();
    } catch {
      change(renew);
    }
  }
  function remove(sent: Draft) {
    const { kind, item } = sent;
    if (item) void save(sent, { name: `delete_${kind}`, id: item.id, version: item.version });
  }
  function toggle(id: string) {
    const task = space.tasks.find((item) => item.id === id);
    if (!task) return;
    const status = task.status === "done" ? "pending" : "done";
    void assistant.act({ name: "update_task", id, version: task.version, status });
  }
  function activate() {
    if (!profile) return setPanel("wake");
    close();
    void voice.enableStandby();
  }
  function talk() {
    if (listening) return voice.stopRecording();
    if (recording) return voice.cancel();
    clear();
    setAside(undefined);
    void voice.listen();
  }

  const minutes = now && inEastern(now).minutes;
  const events = space.events.map(toEntry);
  const expenses: Spending[] = space.expenses.map((line) => ({
    id: line.id,
    label: line.label,
    cents: line.amount_cents,
  }));
  const next = events.find((event) => minutes === undefined || event.start > minutes);
  const pending = sortTasks(space.tasks.filter((task) => task.status === "pending"));
  const recent = space.expenses.map((line) => line.category);
  const refused = reply && reply.decision === "preciser" ? reply.message : undefined;
  const written = draft !== undefined && form === draft.key;
  // L'erreur se lit là où la demande est partie : la fiche, les réglages ou la page.
  const inWindow = written || (form === "model" && panel === "voice");
  const error = inWindow ? undefined : assistant.error;
  const nodes: Node[] = [
    {
      key: "tasks",
      detail: pending.length
        ? pending.length + " à faire"
        : space.tasks.length
          ? "tout est fait"
          : "rien à faire",
    },
    {
      key: "events",
      detail: next ? "à " + hour(next.start) : events.length ? "rien d'autre" : "journée libre",
    },
    { key: "notes", detail: space.notes.length + (space.notes.length > 1 ? " notes" : " note") },
    { key: "expenses", detail: money(space.day.total_cents) },
  ];

  const navigation = <SpaceNav sections={sections} view={view} show={choose} signOut={signOut} />;
  const theme = (
    <button
      className="circle theme"
      aria-disabled={busy || undefined}
      aria-label={dark ? "Mode clair" : "Mode sombre"}
      onClick={() => void assistant.act({ name: "set_theme", theme: dark ? "light" : "dark" })}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );

  function content() {
    switch (view) {
      case "today":
        return (
          <DaySheet
            day={{
              tasks: pending.map(({ id, title, due_date: due }) => ({
                id,
                title,
                done: false,
                due:
                  due && due !== today
                    ? due < today
                      ? "en retard"
                      : dueLabel(due, today).toLowerCase()
                    : undefined,
              })),
              events,
              expenses,
              total: space.day.total_cents,
              note: space.notes[0],
            }}
            now={minutes}
            caption="Heure de l'Est"
            open={choose}
            toggle={toggle}
            busy={busy}
          />
        );
      case "tasks":
        return (
          <Tasks
            tasks={space.tasks}
            today={today}
            busy={busy}
            edit={(task) => open(taskDraft(task))}
            act={assistant.act}
          />
        );
      case "events":
        return (
          <Agenda
            space={space}
            span={agenda}
            setSpan={setAgenda}
            now={minutes}
            edit={(event) => (event ? open(eventDraft(today, event)) : start("event"))}
            expired={() => void refresh()}
          />
        );
      case "notes":
        return (
          <Notes
            notes={space.notes}
            query={query}
            setQuery={setQuery}
            edit={(note) => open(noteDraft(note))}
          />
        );
      case "expenses":
        return (
          <Expenses
            space={space}
            span={spending}
            setSpan={setSpending}
            edit={(expense) => open(expenseDraft(today, expense))}
            expired={() => void refresh()}
          />
        );
    }
  }

  const overlay = (
    <>
      {panel === "menu" && (
        <Modal title="Menu" close={close} drawer>
          {navigation}
        </Modal>
      )}
      {draft && !confirmation && (
        <Editor
          draft={draft}
          change={setDraft}
          save={(action) => void save(draft, action)}
          // Les tâches se suppriment depuis leur liste.
          remove={draft.kind === "task" ? undefined : () => remove(draft)}
          busy={busy}
          close={leave}
          error={written ? (assistant.error ?? refused) : undefined}
          categories={recent}
        />
      )}
      {panel === "voice" && (
        <Modal title="Réglages vocaux" close={close}>
          <p>
            Whisper Base transcrit ta voix sur cet appareil. Seul le texte est traité par ton serveur
            privé avec Ollama, sans frais d'utilisation.
          </p>
          <label className="choice">
            Modèle local
            <select
              aria-disabled={busy || undefined}
              disabled={recording}
              value={model}
              onChange={(event) =>
                void assistant.changeModel(
                  event.target.value === "qwen3.5:9b" ? "qwen3.5:9b" : "qwen3.5:4b",
                )
              }
            >
              <option value="qwen3.5:4b">Qwen3.5 4B</option>
              <option value="qwen3.5:9b">Qwen3.5 9B</option>
            </select>
          </label>
          {form === "model" && (
            <p role="status">{assistant.error ?? reply?.message ?? "Je change de modèle..."}</p>
          )}
          <VoiceSettings
            online={online}
            ready={audio.ready}
            prepare={() => {
              close();
              void voice.prepare();
            }}
            voiceName={voiceName}
            read={read}
            setRead={setRead}
            phrase={phrase}
            setPhrase={setPhrase}
            profile={profile}
            wake={() => setPanel("wake")}
          />
        </Modal>
      )}
      {panel === "wake" && (
        <Modal title="Réveil vocal" close={close}>
          <Profile ready={profile} onChange={setProfile} onActivate={activate} />
        </Modal>
      )}
      {confirmation && (
        <Modal
          title="Confirmer la suppression"
          close={() => void assistant.confirm(confirmation.token, false)}
        >
          <p className={styles.target}>{typeset(reply.message)}</p>
          <p>Sans réponse de ta part, rien n'est supprimé après une minute.</p>
          <div className={styles.buttons}>
            <button
              className="secondary"
              aria-disabled={busy || undefined}
              onClick={() => void assistant.confirm(confirmation.token, false)}
            >
              Annuler
            </button>
            <button
              className="primary danger"
              aria-disabled={busy || undefined}
              onClick={() => void assistant.confirm(confirmation.token, true)}
            >
              Supprimer
            </button>
          </div>
        </Modal>
      )}
    </>
  );

  return (
    <Shell
      theme={dark ? "dark" : "light"}
      now={now}
      skip="Aller à mon espace"
      overlay={overlay}
      rail={navigation}
      bar={[<MenuButton key="menu" open={() => setPanel("menu")} />, theme]}
    >
      <header>
        <Greeting now={now} zone="America/Toronto" />
        <div className="head-tools">
          <MicState stage={stage} cancel={() => voice.cancel()} />
          {theme}
          <button
            className="circle"
            aria-label="Réglages vocaux"
            title="Réglages vocaux"
            onClick={() => {
              voice.cancel();
              setPanel("voice");
            }}
          >
            <Settings2 size={20} />
          </button>
        </div>
      </header>
      {!online && (
        <p role="alert" className="offline">
          Tu es hors ligne. Reconnecte-toi pour envoyer une demande. Rien ne sera rejoué au retour.
        </p>
      )}
      <VoicePanel
        title={view === "today" ? undefined : titles[view]}
        stage={stage}
        level={audio.level}
        progress={audio.progress}
        phrase={phrase}
        online={online}
        busy={busy}
        nodes={nodes}
        target={reply?.target}
        go={choose}
        talk={talk}
        standby={() => (stage === "standby" || listening ? voice.cancel() : activate())}
        send={(text) => {
          setAside(undefined);
          void assistant.send(text);
        }}
        typed={typed}
      >
        <div role="status" ref={answer} tabIndex={-1}>
          {transcript && <q data-testid="transcript">{typeset(transcript)}</q>}
          {loading && <p>Je charge le modèle local. C'est plus long la première fois.</p>}
          {busy && !loading && view !== "today" && (
            <p>{transcript ? "NOVA s'occupe de ta demande..." : "Mise à jour..."}</p>
          )}
          {!busy && reply && !confirmation && !inWindow && (
            <p>
              {typeset(
                (reply.decision === "refuser" && !reply.message.includes("Aucune modification")
                  ? "Aucune modification. "
                  : "") + reply.message,
              )}
            </p>
          )}
          {error && <p className={styles.failure}>{error}</p>}
          {notice && <p>{notice}</p>}
          {stage === "standby" && <p>{typeset(`Dis « ${called(phrase)} », puis attends le signal.`)}</p>}
        </div>
        {!busy && reply?.choices && (
          <div className={styles.choices}>
            {reply.choices.map((choice) => (
              <button
                key={choice.id}
                className="secondary"
                onClick={() => settle(() => assistant.choose(choice.id))}
              >
                <b>{choice.title}</b> {choice.detail}
              </button>
            ))}
            <button className={"link " + styles.byHand} onClick={() => settle(assistant.drop)}>
              Annuler
            </button>
          </div>
        )}
        {!busy && reply?.undo && (
          <button
            className={"link " + styles.byHand}
            onClick={() => settle(() => assistant.undo(reply.undo!))}
          >
            Annuler cette action
          </button>
        )}
        {error && !aside && (
          <button className={"link " + styles.byHand} onClick={() => start(byHand[view][0])}>
            {byHand[view][1]}
          </button>
        )}
        {aside && !draft && !busy && (
          <button className={"link " + styles.byHand} onClick={() => open(aside)}>
            Reprendre ma saisie
          </button>
        )}
        {!transcript && !reply && !error && !notice && !aside && stage === "off" && !busy && (
          <p>{typeset(hints[view])}</p>
        )}
      </VoicePanel>
      <div className="sheet">{content()}</div>
    </Shell>
  );
}
