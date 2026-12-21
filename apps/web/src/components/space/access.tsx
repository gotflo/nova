import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { accessMode, captchaKey, login, startDemo } from "@/auth/client";
import { Brand } from "@/components/brand";
import { Threads } from "@/components/threads";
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
    <form onSubmit={submit} className={styles.fields}>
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
      <button type="submit" aria-disabled={busy || undefined} className="primary">
        {busy ? "Connexion..." : "Se connecter"}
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
        La vérification de sécurité est indisponible. Tu peux revenir à l'accueil pour essayer les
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
              Impossible d'ouvrir la démo. Relance la vérification ou réessaie plus tard.
            </p>
          ) : (
            step === "start" && message && <p role="status">{message}</p>
          )}
          <button className="primary" disabled={step === "busy"} onClick={() => setStep("check")}>
            {step === "busy" ? "Ouverture..." : "Démarrer la démo"}
          </button>
          <small>La vérification Cloudflare Turnstile démarre à ta demande.</small>
        </>
      )}
    </>
  );
}

export function Access({ state, check, signOut, signIn, theme }: Session & { theme: string }) {
  const demo = accessMode === "public";
  const disabled = accessMode === "disabled";

  function content() {
    if (disabled)
      return (
        <p>
          Les comptes sont désactivés sur cette version. Essaie les commandes vocales depuis l'accueil.
        </p>
      );
    switch (state.view) {
      case "checking":
        return <p role="status">Vérification de la session...</p>;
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
        return <p role="status">Déconnexion...</p>;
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
    <div className={"app " + styles.welcome} data-theme={theme}>
      <main className={styles.entry}>
        <div className={styles.promise}>
          <Brand />
          <p>
            Ta voix reste
            <br />
            <em>sur ton appareil.</em>
          </p>
        </div>
        <div className={styles.threads} aria-hidden="true">
          <Threads stage="off" level={0} progress={0} />
          <span data-origin />
          <div>
            <span data-node />
            <span data-node />
            <span data-node />
            <span data-node />
          </div>
        </div>
        <section className={styles.gate}>
          <h1>{disabled ? "Espace indisponible" : demo ? "Ta démo" : "Mon espace"}</h1>
          {state.view === "login" && !demo && (
            <p>Connecte-toi pour retrouver ta journée, tes tâches et tes notes.</p>
          )}
          {content()}
          <Link className="link" href="/" prefetch={false}>
            Retour à l'accueil
          </Link>
        </section>
      </main>
    </div>
  );
}
