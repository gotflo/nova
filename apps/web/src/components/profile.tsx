import { useEffect, useState } from "react";
import { Check, Mic, Trash2 } from "lucide-react";
import { createWakeDetector, MIN_EXAMPLES, type WakeLabel } from "@/voice/wake";
import { LABELS } from "@/voice/wake/profile";

const examples = {
  nova: "Dis « Nova »",
  "ok-nova": "Dis « OK Nova »",
  other: "Dis « Nora » ou « nouveau »",
  noise: "Laisse le bruit ambiant",
};

export function Profile({
  onActivate,
  onChange,
  ready,
}: {
  onActivate: () => void;
  onChange: (active: boolean) => void;
  ready: boolean;
}) {
  const [trainer] = useState(createWakeDetector);
  const [counts, setCounts] = useState({ nova: 0, "ok-nova": 0, other: 0, noise: 0 });
  const [consent, setConsent] = useState(false);
  const [activity, setActivity] = useState("");
  const [error, setError] = useState("");
  const complete = LABELS.every((label) => counts[label] >= MIN_EXAMPLES);
  const busy = !!activity;

  useEffect(() => () => trainer.dispose(), [trainer]);

  async function perform(task: WakeLabel | "train" | "clear") {
    if (busy) return;
    setError("");
    setActivity("Préparation...");
    try {
      if (task === "clear") {
        await trainer.clear();
        onChange(false);
        setCounts({ nova: 0, "ok-nova": 0, other: 0, noise: 0 });
        setConsent(false);
      } else if (task === "train") {
        await trainer.train((p) => setActivity(`Entraînement, ${p} %`));
        onChange(true);
      } else {
        await trainer.collect(task, () => setActivity(examples[task] + " maintenant !"));
        setCounts((c) => ({ ...c, [task]: c[task] + 1 }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Essai interrompu. Réessaie.");
    } finally {
      setActivity("");
    }
  }

  if (ready)
    return (
      <>
        <p className="notice">
          <Check size={19} /> Ton profil vocal est prêt.
        </p>
        <p>
          La veille utilise le micro tant que NOVA reste au premier plan. Attends le signal après le mot
          d'activation, puis dicte ta demande.
        </p>
        <button className="primary" onClick={onActivate}>
          Activer la veille
        </button>
        <button className="link danger" disabled={busy} onClick={() => perform("clear")}>
          <Trash2 size={17} /> Effacer le profil local
        </button>
        {error && <p role="alert">{error}</p>}
      </>
    );

  return (
    <>
      <p>
        Apprends à NOVA à reconnaître ton appel. Fais trois prises d'environ une seconde par ligne.
        Touche le micro, puis attends le signal visuel.
      </p>
      <label className="checkline">
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span>
          J'accepte d'utiliser le micro pour cet entraînement. Seul le profil appris sera conservé sur
          cet appareil. Aucun enregistrement ne sera envoyé.
        </span>
      </label>
      <div className="samples">
        {LABELS.map((label) => (
          <div key={label}>
            <span>{examples[label]}</span>
            <button
              className="secondary"
              disabled={!consent || busy || counts[label] >= MIN_EXAMPLES}
              aria-label={`Enregistrer : ${examples[label]}`}
              onClick={() => perform(label)}
            >
              {counts[label] >= MIN_EXAMPLES ? <Check size={17} /> : <Mic size={17} />} {counts[label]}/
              {MIN_EXAMPLES}
            </button>
          </div>
        ))}
      </div>
      <p
        className="training-status"
        role="status"
        data-done={(complete && !error && !activity) || undefined}
      >
        {error || activity || (complete ? "Prises terminées." : "Micro coupé")}
      </p>
      <button
        className="primary"
        disabled={busy || !complete || !consent}
        onClick={() => perform("train")}
      >
        Entraîner sur cet appareil
      </button>
      <small>Fermer cette fenêtre abandonne les prises en cours.</small>
    </>
  );
}
