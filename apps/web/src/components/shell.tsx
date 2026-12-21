import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Brand } from "./brand";

/** L'heure de l'appareil, connue après l'hydratation seulement. */
export function useNow() {
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const first = window.setTimeout(refresh, 0);
    const clock = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return now;
}

function greeting(now: Date) {
  const hour = now.getHours();
  return hour < 5 || hour >= 18 ? "Bonsoir" : hour < 12 ? "Bonjour" : "Bon après-midi";
}
const longDay = (now: Date, timeZone?: string) =>
  now.toLocaleDateString("fr-CA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  });

/** Sur un téléphone, seule la date reste : le salut prendrait la place du titre. */
export function Greeting({ now, zone }: { now?: Date; zone?: string }) {
  return (
    <p>
      {now && (
        <>
          <span className="salute">{greeting(now)}. Nous sommes </span>
          {longDay(now, zone)}.
        </>
      )}
    </p>
  );
}

// La lueur du fond traverse l'écran entre 6 h et 21 h, comme la lumière dans une pièce.
function sun(now?: Date) {
  if (!now) return 50;
  const hour = now.getHours() + now.getMinutes() / 60;
  return Math.round(Math.min(1, Math.max(0, (hour - 6) / 15)) * 100);
}

export function Shell({
  theme,
  now,
  rail,
  bar,
  skip,
  overlay,
  children,
}: {
  theme: string;
  now?: Date;
  rail: ReactNode;
  bar: [ReactNode, ReactNode];
  skip: string;
  overlay?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="app" data-theme={theme} style={{ "--sun": sun(now) + "%" } as CSSProperties}>
      <a className="skip" href="#main">
        {skip}
      </a>
      <aside>
        <Brand />
        {rail}
      </aside>
      <header className="mobile-bar">
        {bar[0]}
        <Brand />
        {bar[1]}
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      {overlay}
    </div>
  );
}
