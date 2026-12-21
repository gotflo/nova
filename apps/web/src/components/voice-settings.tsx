import type { Phrase } from "@/voice/wake/profile";

/** Réglages communs à l'accueil et à l'espace privé. */
export function VoiceSettings({
  online,
  ready,
  prepare,
  voiceName,
  read,
  setRead,
  phrase,
  setPhrase,
  profile,
  wake,
}: {
  online: boolean;
  ready: boolean;
  prepare: () => void;
  voiceName: string;
  read: boolean;
  setRead: (enabled: boolean) => void;
  phrase: Phrase;
  setPhrase: (phrase: Phrase) => void;
  profile: boolean;
  wake: () => void;
}) {
  return (
    <>
      <button className="secondary" disabled={!online || ready} onClick={prepare}>
        {ready ? "Whisper est prêt" : "Préparer Whisper (environ 102 Mo)"}
      </button>
      <label className="checkline">
        <input
          type="checkbox"
          disabled={!voiceName}
          checked={read && !!voiceName}
          onChange={(event) => setRead(event.target.checked)}
        />
        <span>
          Lire les réponses vocales
          <br />
          <small>{voiceName || "Aucune voix française locale détectée"}</small>
        </span>
      </label>
      <label className="choice">
        Mot d'activation
        <select
          value={phrase}
          onChange={(event) => setPhrase(event.target.value === "nova" ? "nova" : "ok-nova")}
        >
          <option value="nova">Nova</option>
          <option value="ok-nova">OK Nova</option>
        </select>
      </label>
      <button className="link" disabled={!online} onClick={wake}>
        {profile ? "Gérer le profil vocal" : "Configurer le réveil vocal"}
      </button>
    </>
  );
}
