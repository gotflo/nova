import { Plus } from "lucide-react";
import type { Space } from "@/auth/client";
import { money } from "@/components/day-sheet";
import { Unread } from "./agenda";
import { byDate, move, nameDay, nameSpan, scaleOf, spanOf, turns, type Scale, type Span } from "./dates";
import type { Expense } from "./editor";
import styles from "./space.module.css";
import { usePeriod } from "./use-period";

const scales: Record<Scale, [string, string]> = {
  day: ["Jour", "Total du jour"],
  week: ["Semaine", "Total de la semaine"],
  month: ["Mois", "Total du mois"],
};

/** Un tableur ouvre ce fichier tel quel : point-virgule, virgule décimale et accents. */
export function toCsv(expenses: Expense[]) {
  const cell = (text: string) =>
    // Un texte qui commence comme une formule ne doit pas être calculé.
    `"${(/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""')}"`;
  const lines = expenses.map(({ spent_on, label, category, amount_cents }) =>
    [spent_on, cell(label), cell(category), (amount_cents / 100).toFixed(2).replace(".", ",")].join(";"),
  );
  return "\ufeff" + ["Date;Dépense;Catégorie;Montant (CAD)", ...lines].join("\r\n") + "\r\n";
}
function download(expenses: Expense[], span: Span) {
  const url = URL.createObjectURL(new Blob([toCsv(expenses)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `depenses-${span.from}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function Expenses({
  space,
  span,
  setSpan,
  edit,
  expired,
}: {
  space: Space;
  span: Span;
  setSpan: (span: Span) => void;
  edit: (item?: Expense) => void;
  expired: () => void;
}) {
  const today = space.day.date;
  const { period, failed, retry } = usePeriod(span, space, expired);
  const scale = scaleOf(span);
  const [before, after] = turns(span);
  const expenses = period?.expenses ?? [];
  const days = [...byDate(expenses, (line) => line.spent_on)];
  const sums = new Map<string, number>();
  for (const { category, amount_cents } of expenses)
    sums.set(category, (sums.get(category) ?? 0) + amount_cents);
  const shares = [...sums].sort((a, b) => b[1] - a[1]);

  return (
    <div className={styles.spread}>
      <div>
        <div className={styles.top}>
          <h2>{nameSpan(span, today)}</h2>
          <button className="primary" onClick={() => edit()}>
            <Plus size={18} />
            <span>
              Nouvelle<span className={styles.wide}> dépense</span>
            </span>
          </button>
        </div>
        <div className={styles.scales} role="group" aria-label="Période">
          {Object.entries(scales).map(([key, [label]]) => (
            <button
              key={key}
              aria-pressed={scale === key}
              // Passer du mois à la semaine mène à celle d'aujourd'hui si le mois la contient.
              onClick={() =>
                setSpan(
                  spanOf(key as Scale, today >= span.from && today < span.until ? today : span.from),
                )
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className={styles.turn}>
          <button className="link" onClick={() => setSpan(move(span, -1))}>
            {before}
          </button>
          <button className="link" onClick={() => setSpan(move(span, 1))}>
            {after}
          </button>
        </div>
      </div>
      <div className={styles.page} aria-busy={!period && !failed}>
        {failed && <Unread retry={retry} stale={!!period} />}
        {failed && !period ? null : !period ? (
          <p className="quiet">Lecture des dépenses...</p>
        ) : (
          <>
            <div className="receipt-shadow">
              <div className="receipt" data-long>
                <p className="ledger-total">
                  <span>{scale ? scales[scale][1] : "Total de la période"}</span>
                  <strong>{money(period.total_cents)}</strong>
                </p>
                {!days.length && (
                  <p className="quiet">
                    {scale === "day" && span.from === today
                      ? "Aucune dépense aujourd'hui."
                      : "Aucune dépense sur cette période."}
                  </p>
                )}
                {days.map(([day, lines]) => (
                  <section key={day}>
                    {scale !== "day" && <h3>{nameDay(day, today)}</h3>}
                    <ul className="ledger">
                      {lines.map((line) => (
                        <li key={line.id}>
                          <span>
                            <button onClick={() => edit(line)} aria-label={"Modifier " + line.label}>
                              {line.label}
                            </button>
                          </span>
                          <b>{money(line.amount_cents)}</b>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
            {expenses.length > 0 && (
              <button className={"link " + styles.export} onClick={() => download(expenses, span)}>
                Télécharger en format CSV
              </button>
            )}
          </>
        )}
      </div>
      {shares.length > 1 && (
        <section className={styles.shares}>
          <h3>Par catégorie</h3>
          <ul>
            {shares.map(([category, cents]) => (
              <li key={category}>
                <span>{category}</span>
                <b>{money(cents)}</b>
                <i style={{ width: (cents / shares[0][1]) * 100 + "%" }} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
