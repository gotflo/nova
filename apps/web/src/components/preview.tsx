import { ArrowUpRight, CalendarDays, ListChecks, Wallet, type LucideIcon } from "lucide-react";
import type { Section } from "@nova/contracts";
import { titles } from "@/demo/commands";

const meetings = [
  ["10 h 00", "Réunion d’équipe"],
  ["14 h 30", "Café avec Léa"],
  ["18 h 00", "Cours de yoga"],
];
const tasks = ["Préparer la présentation", "Faire les courses", "Envoyer le rapport"];
const expenses = [
  ["Café", "4,50 $"],
  ["Transport", "12,50 $"],
  ["Restaurant", "25,00 $"],
];
const notes = [
  ["Idée de voyage", "Découvrir le parc de la Jacques-Cartier en automne."],
  ["Liste de courses", "Pommes, pain, lait et café."],
];
type Card = "tasks" | "events" | "expenses";

export function SampleContent({
  section,
  done,
  toggle,
  detail = false,
}: {
  section: Section;
  done: boolean[];
  toggle: (i: number) => void;
  detail?: boolean;
}) {
  if (section === "tasks")
    return (
      <div className="checklist">
        {tasks.map((text, i) => (
          <label key={text}>
            <input type="checkbox" checked={done[i]} onChange={() => toggle(i)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    );
  if (section === "events")
    return (
      <div className="agenda">
        {meetings.map(([time, text]) => (
          <div key={time}>
            <time>{time}</time>
            <span>{text}</span>
          </div>
        ))}
      </div>
    );
  if (section === "notes")
    return (
      <div className="notes">
        {notes.map(([title, text]) => (
          <article key={title}>
            <strong>{title}</strong>
            <p>{text}</p>
          </article>
        ))}
      </div>
    );
  return (
    <div className="total">
      <strong>
        42,50 <span>$</span>
      </strong>
      <svg viewBox="0 0 280 50" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={detail ? "shade2" : "shade"} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".3" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        <path
          d="M0 40 Q14 40 30 30 T63 32 T98 33 C116 26 120 12 143 19 S175 33 195 23 S224 4 243 10 S260 21 276 6V50H0Z"
          fill={detail ? "url(#shade2)" : "url(#shade)"}
        />
        <path
          d="M0 40 Q14 40 30 30 T63 32 T98 33 C116 26 120 12 143 19 S175 33 195 23 S224 4 243 10 S260 21 276 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
        />
        <circle cx="276" cy="6" r="3.5" fill="currentColor" />
      </svg>
      {detail &&
        expenses.map(([label, sum]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{sum}</b>
          </div>
        ))}
    </div>
  );
}

export function Summary({
  done,
  toggle,
  open,
}: {
  done: boolean[];
  toggle: (i: number) => void;
  open: (section: Card) => void;
}) {
  const cards: [Card, LucideIcon][] = [
    ["tasks", ListChecks],
    ["events", CalendarDays],
    ["expenses", Wallet],
  ];
  return (
    <section aria-labelledby="day-title" className="summary">
      <div className="section-heading">
        <h2 id="day-title">En un coup d’œil</h2>
        <span>Données d’exemple</span>
      </div>
      <div className="cards">
        {cards.map(([key, Icon]) => (
          <article key={key} className={key}>
            <h3>
              <button onClick={() => open(key)}>
                <span className="card-icon">
                  <Icon size={20} />
                </span>
                {titles[key]}
                <ArrowUpRight size={18} className="ml-auto" />
              </button>
            </h3>
            <SampleContent section={key} done={done} toggle={toggle} />
          </article>
        ))}
      </div>
    </section>
  );
}
