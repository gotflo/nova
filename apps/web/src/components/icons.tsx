import type { ReactNode, SVGProps } from "react";
import type { Section } from "@nova/contracts";

type Props = SVGProps<SVGSVGElement> & { size?: number };

// Même vocabulaire que les fils de voix : un trait souple et un noeud plein.
function draw(content: ReactNode, name: string) {
  function Icon({ size = 22, ...props }: Props) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        {content}
      </svg>
    );
  }
  Icon.displayName = name;
  return Icon;
}
const dot = (cx: number, cy: number, r = 1.7) => <circle className="dot" cx={cx} cy={cy} r={r} />;

export const DayIcon = draw(
  <>
    <path d="M2.8 17.4c3.2-.5 5.6.4 9 .1 3.3-.3 6-.5 9.4-.1M7.2 14a4.9 4.9 0 0 1 9.6 0" />
    <path d="M12 4.2v2M4.9 7.4l1.4 1.3M19.1 7.4l-1.4 1.3" />
    {dot(12, 13.2)}
  </>,
  "DayIcon",
);
export const TasksIcon = draw(
  <>
    <path d="M3.6 7.6 5.5 9.7 9.2 5M13 7.6c2.4-.3 5 .2 7.4-.1M13 16.6c2.4.3 5-.2 7.4.1" />
    {dot(6.4, 16.6, 2)}
  </>,
  "TasksIcon",
);
export const AgendaIcon = draw(
  <>
    <path d="M5.9 6h12.3c1 0 1.6.7 1.6 1.6l-.1 10.6c0 1-.7 1.6-1.6 1.6H5.8c-1 0-1.6-.7-1.6-1.6l.1-10.6c0-1 .7-1.6 1.6-1.6ZM4.4 10.6h15.2M8.4 3.9v3.6M15.6 3.9v3.6" />
    {dot(15.2, 15.2)}
  </>,
  "AgendaIcon",
);
export const NotesIcon = draw(
  <>
    <path d="M14.4 3.9H7c-1 0-1.6.7-1.6 1.6v13c0 1 .7 1.6 1.6 1.6h10c1 0 1.6-.7 1.6-1.6V8.2l-4.2-4.3ZM14.2 4.2v4h4.2" />
    <path d="M8.8 12c1.4-.5 2.3.5 3.6 0s1.8.3 2.8 0" />
    {dot(9.6, 16)}
  </>,
  "NotesIcon",
);
export const ExpensesIcon = draw(
  <>
    <path d="M5.8 3.9h12.4v16l-2.1-1.4-2 1.4-2.1-1.4-2.1 1.4-2-1.4-2.1 1.4v-16ZM9 8.3h6M9 12.2h2.6" />
    {dot(14.5, 12.2)}
  </>,
  "ExpensesIcon",
);
export const MicIcon = draw(
  <path d="M12 3.2c1.8 0 3 1.3 3 3v5.2c0 1.8-1.2 3-3 3s-3-1.2-3-3V6.2c0-1.7 1.2-3 3-3ZM5.7 11.2c.1 3.7 2.6 6.2 6.3 6.2s6.2-2.5 6.3-6.2M12 17.5v3.3" />,
  "MicIcon",
);
export const MicOffIcon = draw(
  <path d="M15 10V6.2c0-1.7-1.2-3-3-3-1.3 0-2.4.8-2.8 2M9 9.6v1.8c0 1.8 1.2 3 3 3 .7 0 1.3-.2 1.8-.5M5.7 11.2c.1 3.7 2.6 6.2 6.3 6.2 1.5 0 2.8-.4 3.8-1.2M18.3 11.2c0 .9-.2 1.8-.5 2.6M12 17.5v3.3M4.2 4l15.6 16" />,
  "MicOffIcon",
);
// Activer la veille, c'est demander à NOVA de tendre l'oreille.
export const EarIcon = draw(
  <>
    <path d="M6.6 9.6C6.5 6.2 8.9 3.6 12.2 3.6c3.2 0 5.5 2.3 5.5 5.3 0 3.7-3.1 4.3-3.7 7-.5 2.2-1.3 4.5-3.8 4.5-1.9 0-3.2-1.3-3.3-3.2" />
    <path d="M9.7 9.7c0-1.7 1-2.8 2.5-2.8s2.4 1 2.4 2.3c0 1.8-2.2 1.9-2.2 3.8" />
  </>,
  "EarIcon",
);

export const sectionIcons = {
  today: DayIcon,
  tasks: TasksIcon,
  events: AgendaIcon,
  notes: NotesIcon,
  expenses: ExpensesIcon,
} satisfies Record<Section, typeof DayIcon>;
