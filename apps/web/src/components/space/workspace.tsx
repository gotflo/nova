import { useEffect, useState } from "react";
import type { Space } from "@/auth/client";
import { Modal } from "@/components/modal";
import { NoteList } from "@/components/notes";
import { Shell, useNow } from "@/components/shell";
import { RequestForm } from "@/components/voice-panel";
import { previewCommand, titles } from "@/demo/commands";
import { MenuButton, pushView, SpaceNav, viewFrom } from "./frame";
import styles from "./space.module.css";

const sections = ["notes", "tasks"] as const;
type View = (typeof sections)[number];

function Collection({ space, view }: { space: Space; view: View }) {
  if (!space[view].length)
    return (
      <p className="quiet">
        {view === "notes" ? "Aucune note pour le moment." : "Aucune tâche pour le moment."}
      </p>
    );
  if (view === "notes") return <NoteList notes={space.notes} />;
  return (
    <ul className={styles.tasks}>
      {space.tasks.map((task) => (
        <li key={task.id} data-done={task.status === "done"}>
          <div>
            <strong>{task.title}</strong>
            <div className={styles.meta}>{task.status === "done" ? "Terminée" : "À faire"}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Démonstration publique : consultation seule, sur des données fictives. */
export function DemoWorkspace({
  space,
  theme,
  signOut,
}: {
  space: Space;
  theme: string;
  signOut: () => Promise<void>;
}) {
  const now = useNow();
  const [view, setView] = useState<View>(() => viewFrom(sections));
  const [menu, setMenu] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    function back() {
      setMessage("");
      setView(viewFrom(sections));
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  function show(next: View) {
    if (next !== view) {
      pushView(next);
      setView(next);
    }
    setMenu(false);
    const count = space[next].length;
    setMessage(`${titles[next]} : ${count} ${count > 1 ? "éléments" : "élément"}.`);
  }
  function send(text: string) {
    const target = previewCommand(text)?.target;
    if (target === "notes" || target === "tasks") show(target);
    else setMessage("Aucune modification. Essaie « Ouvre mes notes » ou « Ouvre mes tâches ».");
  }

  const navigation = <SpaceNav sections={sections} view={view} show={show} signOut={signOut} />;
  return (
    <Shell
      theme={theme}
      now={now}
      skip="Aller à mon espace"
      rail={navigation}
      bar={[<MenuButton key="menu" open={() => setMenu(true)} />, null]}
      overlay={
        menu && (
          <Modal title="Menu" close={() => setMenu(false)} drawer>
            {navigation}
          </Modal>
        )
      }
    >
      <header>
        <p>Démo temporaire</p>
      </header>
      <section className="voice" data-compact aria-label="Assistant">
        <h1>{titles[view]}</h1>
        <div className="write">
          <RequestForm send={send} />
        </div>
        <p role="status" className="answer">
          {message || "Données d'exemple pour cette visite. Essaie « Ouvre mes tâches »."}
        </p>
      </section>
      <div className="sheet">
        <Collection space={space} view={view} />
      </div>
    </Shell>
  );
}
