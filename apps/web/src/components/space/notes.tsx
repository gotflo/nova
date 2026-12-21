import { useState } from "react";
import { Plus } from "lucide-react";
import type { Space } from "@/auth/client";
import { typeset } from "@/components/typeset";
import { normalize } from "@/demo/commands";
import type { Note } from "./editor";
import styles from "./space.module.css";

const long = (body: string) => body.length > 480 || body.split("\n").length > 10;

export function Notes({
  notes,
  query,
  setQuery,
  edit,
}: {
  notes: Space["notes"];
  query: string;
  setQuery: (query: string) => void;
  edit: (item?: Note) => void;
}) {
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const wanted = normalize(query);
  const found = notes.filter(({ title, body }) => normalize(`${title} ${body}`).includes(wanted));
  const title = wanted
    ? found.length > 1
      ? `${found.length} notes trouvées`
      : found.length
        ? "Une note trouvée"
        : "Rien trouvé"
    : notes.length > 1
      ? `${notes.length} notes`
      : notes.length
        ? "Une note"
        : "Aucune note";
  return (
    <>
      <div className="section-heading">
        <h2>{title}</h2>
        <button className="primary" onClick={() => edit()}>
          <Plus size={18} />
          Nouvelle note
        </button>
      </div>
      {notes.length > 0 && (
        <label className={styles.search}>
          <span className="sr-only">Chercher dans mes notes</span>
          <input
            type="search"
            autoComplete="off"
            maxLength={100}
            value={query}
            placeholder="Chercher dans mes notes"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {!notes.length && (
        <p className="quiet">
          {typeset("Dis « Prends une note, la clé est chez Marc », ou écris-la à la main.")}
        </p>
      )}
      {notes.length > 0 && !found.length && (
        <p className="quiet">{typeset(`Aucune note ne contient « ${query.trim()} ».`)}</p>
      )}
      <div className="notes">
        {found.map((note) => {
          const folded = long(note.body) && !unfolded.includes(note.id);
          return (
            <article className="paper" key={note.id} data-folded={folded || undefined}>
              <strong>
                <button onClick={() => edit(note)} aria-label={"Modifier " + note.title}>
                  {note.title}
                </button>
              </strong>
              <p>{note.body}</p>
              {folded && (
                <button className="link" onClick={() => setUnfolded([...unfolded, note.id])}>
                  Lire la suite
                </button>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
