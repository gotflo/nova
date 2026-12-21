export function NoteList({ notes }: { notes: { id?: string; title: string; body: string }[] }) {
  return (
    <div className="notes">
      {notes.map((note, index) => (
        <article className="paper" key={note.id ?? index}>
          <strong>{note.title}</strong>
          <p>{note.body}</p>
        </article>
      ))}
    </div>
  );
}
