import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { LoaderCircle, Square, X } from "lucide-react";
import type { Section } from "@nova/contracts";
import { titles } from "@/demo/commands";
import type { Stage } from "@/voice/session";
import type { Phrase } from "@/voice/wake/profile";
import { EarIcon, MicIcon, MicOffIcon } from "./icons";
import { Threads } from "./threads";

const states: Record<Stage, string> = {
  off: "Micro coupé",
  standby: "En veille",
  starting: "Activation...",
  listening: "Je t'écoute",
  loading: "Micro coupé",
  transcribing: "Micro coupé",
  speaking: "Lecture en cours",
};
export const called = (phrase: Phrase) => (phrase === "nova" ? "Nova" : "OK Nova");

export function MicState({ stage, cancel }: { stage: Stage; cancel: () => void }) {
  const active = stage === "standby" || stage === "listening";
  return (
    <button
      className="micro-state"
      data-active={active}
      disabled={stage === "off"}
      onClick={cancel}
      // Le nom lu commence par ce qui est écrit, puis dit ce que fait le bouton.
      aria-label={
        states[stage] + (stage === "off" ? "" : active ? ", couper le micro" : ", interrompre")
      }
    >
      {active ? <MicIcon size={17} /> : <MicOffIcon size={17} />}
      <span role="status">{states[stage]}</span>
    </button>
  );
}

/** Le titre parle à la place de NOVA et change avec ce qu'elle est en train de faire. */
function headline(stage: Stage, phrase: Phrase, progress: number, busy: boolean): [string, string] {
  if (busy) return ["Un instant,", "je m'en occupe."];
  switch (stage) {
    case "off":
      return ["Ta journée,", "de vive voix."];
    case "standby":
      return ["Je tends l'oreille.", `Dis « ${called(phrase)} ».`];
    case "starting":
      return ["Une seconde,", "j'ouvre le micro."];
    case "loading":
      return ["Je me prépare,", `${progress} %`];
    case "listening":
      return ["Je t'écoute.", "Parle maintenant."];
    case "transcribing":
      return ["J'ai entendu.", "Je mets ça par écrit."];
    case "speaking":
      return ["Voici", "ma réponse."];
  }
}

export type Node = { key: Section; detail: string };

type Typed = readonly [text: string, set: (text: string) => void];
export function RequestForm({
  disabled = false,
  busy = false,
  send,
  kept,
}: {
  disabled?: boolean;
  busy?: boolean;
  send: (text: string) => void;
  /** Le texte tapé, s'il doit survivre à un onglet caché. */
  kept?: Typed;
}) {
  const own = useState("");
  const [typed, setTyped] = kept ?? own;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || busy || !typed.trim()) return;
    send(typed.trim());
    setTyped("");
  }
  return (
    <form className="request" onSubmit={submit}>
      <input
        aria-label="Écris ta demande"
        value={typed}
        disabled={disabled}
        onChange={(event) => setTyped(event.target.value)}
        maxLength={2000}
        placeholder="Ou écris ici"
        autoComplete="off"
        enterKeyHint="send"
      />
      <button
        type="submit"
        aria-label="Envoyer la demande"
        aria-disabled={disabled || busy || !typed.trim() || undefined}
      >
        {busy ? <LoaderCircle className="loading" size={20} /> : "Envoyer"}
      </button>
    </form>
  );
}

export function VoicePanel({
  title,
  stage,
  level,
  progress,
  phrase,
  online,
  busy = false,
  nodes,
  target,
  go,
  talk,
  standby,
  send,
  typed,
  children,
}: {
  title?: string;
  stage: Stage;
  level: number;
  progress: number;
  phrase: Phrase;
  online: boolean;
  busy?: boolean;
  nodes: Node[];
  target?: Section;
  go: (section: Section) => void;
  talk: () => void;
  standby: () => void;
  send: (text: string) => void;
  typed?: Typed;
  children: ReactNode;
}) {
  const listening = stage === "listening";
  const recording = stage !== "off" && stage !== "standby";
  const awake = stage === "standby" || listening;
  const [first, second] = headline(stage, phrase, progress, busy);
  const chosen = target ? nodes.findIndex((node) => node.key === target) : -1;
  const action = listening
    ? "Terminer"
    : stage === "speaking"
      ? "Arrêter la voix"
      : recording
        ? "Annuler"
        : "Parler";

  return (
    <section
      className="voice"
      aria-label="Assistant vocal"
      data-stage={stage}
      data-compact={title ? true : undefined}
    >
      <h1>
        {title ?? (
          <>
            {first} <em>{second}</em>
          </>
        )}
      </h1>
      <div className="answer">{children}</div>
      <div className="scene">
        {!title && (
          <Threads
            stage={stage}
            level={level}
            progress={progress}
            busy={busy}
            target={chosen < 0 ? undefined : chosen}
          />
        )}
        <button
          className="talk"
          disabled={!online}
          aria-disabled={busy || undefined}
          onClick={() => !busy && talk()}
        >
          <span className="talk-disc" data-origin style={{ "--level": level } as CSSProperties}>
            {listening ? (
              <Square fill="currentColor" size={24} />
            ) : recording ? (
              <X size={30} />
            ) : (
              <MicIcon size={36} />
            )}
          </span>
          {action}
        </button>
        {!title && (
          <ul className="nodes">
            {nodes.map(({ key, detail }) => (
              <li key={key}>
                <button onClick={() => go(key)} data-target={key === target || undefined}>
                  <span className="node" data-node />
                  <span>
                    <b>{titles[key]}</b> <span className="node-detail">{detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="write">
        <RequestForm disabled={!online} busy={busy} send={send} kept={typed} />
        <button
          className="secondary"
          disabled={!online || (recording && !listening)}
          aria-disabled={busy || undefined}
          onClick={() => !busy && standby()}
        >
          {awake ? <MicOffIcon size={19} /> : <EarIcon size={20} />}
          {awake ? "Couper le micro" : "Activer la veille"}
        </button>
      </div>
      {stage === "loading" && (
        <progress max={100} value={progress} aria-label="Chargement de Whisper" className="sr-only" />
      )}
    </section>
  );
}
