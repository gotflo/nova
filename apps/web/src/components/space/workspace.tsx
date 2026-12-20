import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUp,
  CheckSquare,
  Keyboard,
  LockKeyhole,
  LogOut,
  NotebookText,
} from "lucide-react";
import Link from "next/link";
import { Wave } from "@/components/orb";
import { previewCommand, titles } from "@/demo/commands";
import type { Space } from "@/auth/client";
import styles from "./space.module.css";

type View = "notes" | "tasks";
function selected(): View {
  return new URLSearchParams(window.location.search).get("vue") === "tasks" ? "tasks" : "notes";
}

function Collection({ space, view }: { space: Space; view: View }) {
  if (!space[view].length)
    return (
      <p className={styles.empty}>
        {view === "notes" ? <NotebookText size={28} /> : <CheckSquare size={28} />}
        {view === "notes" ? "Aucune note pour le moment." : "Aucune tâche pour le moment."}
      </p>
    );
  if (view === "notes")
    return (
      <div className={styles.notes}>
        {space.notes.map((note) => (
          <article key={note.id}>
            <h2>{note.title}</h2>
            <p>{note.body}</p>
          </article>
        ))}
      </div>
    );
  return (
    <ul className={styles.tasks}>
      {space.tasks.map((task) => (
        <li key={task.id}>
          <span>{task.title}</span>
          <small>{task.status === "done" ? "Terminée" : "À faire"}</small>
        </li>
      ))}
    </ul>
  );
}

export function Workspace({ space, signOut }: { space: Space; signOut: () => Promise<void> }) {
  const [view, setView] = useState<View>(selected);
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    function back() {
      setTyped("");
      setMessage("");
      setView(selected());
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  function show(next: View) {
    if (next !== view) {
      window.history.pushState(null, "", "?vue=" + next);
      setView(next);
    }
    setTyped("");
    setMessage(
      titles[next] + " · " + space[next].length + (space[next].length > 1 ? " éléments" : " élément"),
    );
  }

  function navigate(event: FormEvent) {
    event.preventDefault();
    const target = previewCommand(typed)?.target;
    if (target === "notes" || target === "tasks") show(target);
    else {
      setTyped("");
      setMessage("Aucune modification. Essaie « Ouvre mes notes » ou « Ouvre mes tâches ».");
    }
  }

  const brand = (
    <div className="brand">
      <Wave small />
      NOVA
    </div>
  );
  const home = (
    <Link className={styles.back} href="/" prefetch={false}>
      <ArrowLeft size={17} />
      Retour à l’accueil
    </Link>
  );
  const navigation = (
    <nav aria-label="Rubriques de mon espace">
      {(["notes", "tasks"] as const).map((section) => (
        <button
          key={section}
          aria-current={section === view ? "page" : undefined}
          onClick={() => show(section)}
        >
          {section === "notes" ? <NotebookText /> : <CheckSquare />}
          {titles[section]}
        </button>
      ))}
    </nav>
  );

  return (
    <>
      <a href="#espace" className="skip">
        Aller à mon espace
      </a>
      <aside>
        {brand}
        {navigation}
        <div className="side-end">{home}</div>
      </aside>
      <div className="mobile-bar">
        {brand}
        {home}
      </div>
      <main id="espace" className={styles.workspace}>
        <header>
          <div className="eyebrow">
            <LockKeyhole size={16} />
            {space.profile.is_demo ? "Démo temporaire" : "Mon espace"}
          </div>
          <button className="secondary" onClick={signOut}>
            <LogOut size={16} />
            Se déconnecter
          </button>
        </header>
        <div className={styles.mobileNav}>{navigation}</div>
        <section className={styles.reader}>
          <h1>{titles[view]}</h1>
          <p>
            {space.profile.is_demo
              ? "Données d’exemple pour cette visite."
              : "Consultation en lecture seule."}
          </p>
          <form onSubmit={navigate} className={styles.command}>
            <Keyboard size={21} />
            <input
              aria-label="Écris ta demande"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              maxLength={2000}
              placeholder="Écris ta demande…"
            />
            <button type="submit" aria-label="Envoyer la demande" disabled={!typed.trim()}>
              <ArrowUp size={20} />
            </button>
          </form>
          <p role="status" className={styles.feedback}>
            {message || "Essaie « Ouvre mes notes » ou « Ouvre mes tâches »."}
          </p>
        </section>
        <Collection space={space} view={view} />
      </main>
    </>
  );
}
