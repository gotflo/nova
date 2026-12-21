import { CalendarDays, Check, Flag, Pencil, Plus, Trash2 } from "lucide-react";
import type { Manual } from "@/auth/client";
import { typeset } from "@/components/typeset";
import { dayMonth, formatDay, nameDay, shift } from "./dates";
import { priorities, type Task } from "./editor";
import styles from "./space.module.css";

/** Ce qui est dû d'abord, ce qui est fait en dernier. Le reste garde son ordre. */
export function sortTasks(tasks: Task[]) {
  const rank = ({ status, due_date }: Task) =>
    status === "done" ? "2" : due_date ? "0" + due_date : "1";
  return [...tasks].sort((a, b) => (rank(a) < rank(b) ? -1 : Number(rank(a) > rank(b))));
}
export function dueLabel(date: string, today: string) {
  const near = date >= shift(today, -1) && date <= shift(today, 1);
  if (near) return nameDay(date, today);
  // L'année ne se dit que si elle change.
  return date.slice(0, 4) === today.slice(0, 4) ? dayMonth(date) : formatDay(date);
}

export function Tasks({
  tasks,
  today,
  busy,
  edit,
  act,
}: {
  tasks: Task[];
  today: string;
  busy: boolean;
  edit: (task?: Task) => void;
  act: (action: Manual) => void;
}) {
  const left = tasks.filter((task) => task.status === "pending").length;
  return (
    <>
      <div className="section-heading">
        <h2>{left ? `${left} à faire` : tasks.length ? "Tout est fait" : "Aucune tâche"}</h2>
        <button className="primary" onClick={() => edit()}>
          <Plus size={18} />
          Nouvelle tâche
        </button>
      </div>
      {!tasks.length ? (
        <p className="quiet">
          {typeset("Dis « Crée la tâche acheter du pain », ou ajoute-la à la main.")}
        </p>
      ) : (
        <ul className={styles.tasks}>
          {sortTasks(tasks).map((task) => {
            const { id, version, title, status, priority, due_date } = task;
            const done = status === "done";
            const late = !done && due_date !== null && due_date < today;
            return (
              <li
                key={id}
                data-done={done}
                data-plain={(priority === "normal" && !due_date) || undefined}
              >
                <button
                  className={styles.tick}
                  aria-disabled={busy || undefined}
                  aria-label={(done ? "Rouvrir " : "Terminer ") + title}
                  title={done ? "Rouvrir" : "Terminer"}
                  onClick={() =>
                    !busy && act({ name: "update_task", id, version, status: done ? "pending" : "done" })
                  }
                >
                  <Check size={19} />
                </button>
                <div className={styles.line}>
                  <strong>{title}</strong>
                  {/* À l'écran, seul ce qui sort de l'ordinaire s'affiche. Tout reste lu à voix haute. */}
                  <div className={styles.meta}>
                    <span className="sr-only">{done ? "Terminée" : "À faire"}</span>
                    <span
                      className={priority === "normal" ? "sr-only" : undefined}
                      data-priority={priority}
                    >
                      <Flag size={15} />
                      Priorité {priorities[priority].toLowerCase()}
                    </span>
                    {due_date && (
                      <time dateTime={due_date} data-late={late || undefined}>
                        <CalendarDays size={15} />
                        {late && "En retard, "}
                        {late ? dueLabel(due_date, today).toLowerCase() : dueLabel(due_date, today)}
                      </time>
                    )}
                  </div>
                </div>
                <div className={styles.tools}>
                  <button aria-label={"Modifier " + title} title="Modifier" onClick={() => edit(task)}>
                    <Pencil size={18} />
                  </button>
                  <button
                    aria-disabled={busy || undefined}
                    aria-label={"Supprimer " + title}
                    title="Supprimer"
                    onClick={() => !busy && act({ name: "delete_task", id, version })}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
