import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { accessMode, captchaKey, login, startDemo } from "@/auth/client";
import { Orb, Wave } from "@/components/orb";
import { Challenge } from "./challenge";
import type { useSession } from "./use-session";
import styles from "./space.module.css";

type Session = ReturnType<typeof useSession>;
type Credentials = Pick<Session, "signIn"> & { message?: string };

function Login({ signIn, message }: Credentials) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password"));
    setBusy(true);
    setError(false);
    try {
      await signIn(() => login(email, password));
    } catch {
      const input = form.elements.namedItem("password");
      if (input instanceof HTMLInputElement) input.value = "";
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.accessForm}>
      <label>
        Courriel
        <input
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          placeholder="nom@exemple.ca"
          spellCheck={false}
          required
          maxLength={254}
        />
      </label>
      <label>
        Mot de passe
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error ? (
        <p role="alert">
          Connexion impossible. Vérifie tes identifiants et ta connexion, puis réessaie.
        </p>
      ) : (
        !busy && message && <p role="status">{message}</p>
      )}
      <button type="submit" disabled={busy} className="primary">
        {busy ? "Connexion…" : "Se connecter"} <ArrowRight size={18} />
      </button>
    </form>
  );
}

function Demo({ signIn, message }: Credentials) {
  const [step, setStep] = useState<"start" | "check" | "busy" | "error">("start");
  const failed = useCallback(() => setStep("error"), []);
  const verified = useCallback(
    (token: string) => {
      setStep("busy");
      void signIn(() => startDemo(token)).catch(failed);
    },
    [signIn, failed],
  );

  if (!captchaKey)
    return (
      <p>
        La vérification de sécurité est indisponible. Tu peux revenir à l’accueil pour essayer les
        commandes locales.
      </p>
    );
  return (
    <>
      <p>
        Ton espace temporaire contient des données fictives. La démo est limitée à cette visite et les
        données sont supprimées après 24 h.
      </p>
      {step === "check" ? (
        <Challenge verified={verified} failed={failed} />
      ) : (
        <>
          {step === "error" ? (
            <p role="alert">
              Impossible d’ouvrir la démo. Relance la vérification ou réessaie plus tard.
            </p>
          ) : (
            step === "start" && message && <p role="status">{message}</p>
          )}
          <button className="primary" disabled={step === "busy"} onClick={() => setStep("check")}>
            {step === "busy" ? "Ouverture…" : "Démarrer la démo"} <ArrowRight size={18} />
          </button>
          <small>La vérification Cloudflare Turnstile démarre à ta demande.</small>
        </>
      )}
    </>
  );
}

export function Access({ state, check, signOut, signIn }: Session) {
  const demo = accessMode === "public";
  const disabled = accessMode === "disabled";

  function content() {
    if (disabled)
      return (
        <p>
          Les comptes sont désactivés sur cette version. Essaie les commandes vocales depuis l’accueil.
        </p>
      );
    switch (state.view) {
      case "checking":
        return <p role="status">Vérification de la session…</p>;
      case "unavailable":
        return (
          <>
            <p role="alert">Impossible de vérifier ta session. Vérifie ta connexion et réessaie.</p>
            <button className="primary" onClick={check}>
              Réessayer
            </button>
          </>
        );
      case "signing-out":
        return <p role="status">Déconnexion…</p>;
      case "retry-logout":
        return (
          <>
            <p role="alert">
              Tes données sont masquées. La fermeture de la session doit encore être confirmée.
            </p>
            <button className="primary" onClick={signOut}>
              Réessayer la déconnexion
            </button>
          </>
        );
      case "login":
        return demo ? (
          <Demo signIn={signIn} message={state.message} />
        ) : (
          <Login signIn={signIn} message={state.message} />
        );
    }
  }

  return (
    <main className={styles.entry}>
      <div className={styles.panel}>
        <div className={styles.artwork}>
          <div className="brand">
            <Wave small />
            NOVA
          </div>
          <Orb level={0} stage="off" />
          <div className={styles.caption}>
            <ShieldCheck size={18} />
            {demo ? "Données d’exemple" : "Accès personnel"}
          </div>
        </div>
        <section className={styles.gate}>
          <div className="eyebrow">
            <LockKeyhole size={17} /> {demo ? "Session anonyme" : "Espace privé"}
          </div>
          <h1>{disabled ? "Espace indisponible" : demo ? "Ta démo" : "Mon espace"}</h1>
          {state.view === "login" && !demo && (
            <p>Connecte-toi pour retrouver tes notes et tes tâches.</p>
          )}
          {content()}
          <Link className={styles.back} href="/" prefetch={false}>
            <ArrowLeft size={16} />
            Retour à l’accueil
          </Link>
        </section>
      </div>
    </main>
  );
}
