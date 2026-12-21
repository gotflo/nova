import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ApiError,
  choose,
  confirm,
  manual,
  prepareModel,
  resetContext,
  sendCommand,
  undo,
  type Manual,
  type Model,
  type Reply,
} from "@/auth/client";
import { VoiceSession } from "@/voice/session";
import { useKept } from "./keep";

type Outcome = {
  transcript?: string;
  reply?: Reply;
  error?: string;
  status?: number;
  /** La fenêtre qui a fait la demande : un refus ne s'affiche jamais dans la suivante. */
  form?: string;
};
type About = Pick<Outcome, "transcript" | "form">;
const interrupted = "Demande interrompue.";

/**
 * Les demandes de l'espace, une à la fois. `follow` est appelé au départ de chaque
 * demande et rend la fonction qui suivra sa réponse.
 */
export function useAssistant(refresh: () => Promise<void>, follow: () => (reply: Reply) => void) {
  const [model, setModel] = useKept<Model>("model", "qwen3.5:4b");
  const [outcome, setOutcome] = useKept<Outcome>("outcome", {});
  const [busy, setBusy] = useKept("busy", false);
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(true);
  const pending = useRef(busy);
  const active = useRef(false);

  // Une seule session micro par espace, avec le modèle du dernier rendu.
  const receive = useRef<(text: string) => Promise<string>>(async () => "");
  const [voice] = useState(() => new VoiceSession((text) => receive.current(text)));
  useLayoutEffect(() => {
    pending.current = busy;
    receive.current = async (text) => {
      const result = await execute(() => understand(text), { transcript: text });
      return result?.reply?.message ?? result?.error ?? interrupted;
    };
  });

  useEffect(() => {
    active.current = true;
    function network() {
      setOnline(navigator.onLine);
      if (!navigator.onLine) voice.cancel();
    }
    const init = window.setTimeout(network, 0);
    window.addEventListener("offline", network);
    window.addEventListener("online", network);
    return () => {
      active.current = false;
      window.clearTimeout(init);
      window.removeEventListener("offline", network);
      window.removeEventListener("online", network);
      voice.dispose();
    };
  }, [voice]);

  // Le modèle se charge dès l'ouverture. Une panne se signale à la première demande.
  useEffect(() => {
    void prepareModel(model).catch(() => undefined);
  }, [model]);

  async function understand(text: string) {
    const slow = window.setTimeout(() => setLoading(true), 700);
    try {
      await prepareModel(model);
    } finally {
      window.clearTimeout(slow);
      setLoading(false);
    }
    if (!active.current) throw new Error(interrupted);
    return sendCommand(text, model);
  }

  /** La réponse est gardée même si l'onglet a été caché entre-temps. */
  async function execute(
    request: () => Promise<Reply>,
    about: About = {},
  ): Promise<Outcome | undefined> {
    if (!active.current || pending.current) return;
    pending.current = true;
    setBusy(true);
    setOutcome(about);
    const arrive = follow();
    let result: Outcome;
    try {
      const reply = await request();
      result = { ...about, reply };
      if (active.current && reply.confirmation) voice.cancel();
      if (reply.decision === "executer") await refresh();
      if (active.current) arrive(reply);
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : "Vérifie ta connexion et réessaie.";
      const status = cause instanceof ApiError ? cause.status : undefined;
      result = { ...about, error, status };
      if (status === 401 || status === 409) await refresh();
    }
    setOutcome(result);
    setBusy(false);
    return result;
  }

  function request(work: () => Promise<Reply>, about?: About) {
    voice.cancel();
    return execute(work, about);
  }

  function changeModel(next: Model) {
    return request(
      async () => {
        await resetContext();
        setModel(next);
        return { decision: "executer", message: "Modèle changé. Une nouvelle conversation commence." };
      },
      { form: "model" },
    );
  }

  return {
    ...outcome,
    busy,
    loading,
    online,
    model,
    voice,
    clear: () => setOutcome({}),
    changeModel,
    send: (text: string) => request(() => understand(text), { transcript: text }),
    act: (action: Manual, form?: string, id?: string) => request(() => manual(action, id), { form }),
    /** « Laisse tomber » : le choix ou la question en attente est oublié des deux côtés. */
    drop: () => request(() => sendCommand("Laisse tomber", model)),
    choose: (id: string) => request(() => choose(id)),
    confirm: (token: string, accept: boolean) => request(() => confirm(token, accept)),
    undo: (token: string) => request(() => undo(token)),
  };
}

export type Assistant = ReturnType<typeof useAssistant>;
