import { useEffect, useRef } from "react";
import type { Stage } from "@/voice/session";

type Props = { stage: Stage; level: number; progress: number; busy?: boolean; target?: number };
type Point = { x: number; y: number };

const tints = {
  amber: "251,198,120",
  gold: "252,222,160",
  mint: "231,244,213",
  sage: "178,192,158",
};
// Chaque fil a son propre débit : arrivée, écart, oscillations, syllabes, ampleur, teinte.
const threads: [number, number, number, number, number, keyof typeof tints][] = [
  [0, -1, 15, 3, 1, "gold"],
  [0, -0.62, 7, 2, 1.1, "amber"],
  [1, -0.44, 11, 4, 0.85, "mint"],
  [1, -0.12, 5, 2, 0.95, "amber"],
  [2, 0.16, 13, 5, 0.75, "gold"],
  [2, 0.42, 4, 1, 1.1, "mint"],
  [3, 0.66, 9, 3, 0.9, "amber"],
  [3, 1, 3, 1, 1, "sage"],
];
const steps = 130;

const bezier = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/**
 * La voix part du bouton et rejoint les rubriques. Les positions sont lues dans
 * la page, le dessin suit donc la mise en page du téléphone comme de l'ordinateur.
 */
export function Threads(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  const redraw = useRef<() => void>(undefined);

  useEffect(() => {
    live.current = props;
    redraw.current?.();
  });

  useEffect(() => {
    const element = canvas.current;
    const scene = element?.parentElement;
    const ctx = element?.getContext("2d");
    if (!element || !scene || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let origin: Point = { x: 0, y: 0 };
    let radius = 0;
    let nodes: Point[] = [];
    let size = { width: 0, height: 0 };
    let frame = 0;
    let last = 0;
    let phase = 0;
    let voice = 0;
    let visible = true;

    function measure() {
      const box = element!.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      size = { width: box.width, height: box.height };
      element!.width = Math.round(box.width * scale);
      element!.height = Math.round(box.height * scale);
      ctx!.setTransform(scale, 0, 0, scale, 0, 0);
      const center = (target: Element): Point => {
        const r = target.getBoundingClientRect();
        return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
      };
      const start = scene!.querySelector("[data-origin]");
      radius = start ? start.getBoundingClientRect().width / 2 : 0;
      if (start) origin = center(start);
      nodes = Array.from(scene!.querySelectorAll("[data-node]"), center);
      paint();
    }

    function paint() {
      const { stage, progress, busy, target } = live.current;
      const working = busy || stage === "transcribing";
      ctx!.clearRect(0, 0, size.width, size.height);
      if (!nodes.length) return;
      const room = Math.min(origin.y, size.height - origin.y) - 6;
      threads.forEach(([to, spread, turns, packets, gain, tint], index) => {
        const end = nodes[to % nodes.length];
        const start = { x: origin.x + radius * 0.86, y: origin.y + spread * radius * 0.42 };
        const reach = end.x - start.x;
        const bow = spread * room * 0.98;
        const chosen = target === undefined || target === to;
        const strength = chosen ? 1 : 0.28;
        const amplitude = Math.min(reach * 0.03, 7) * gain * (1 + voice * 3.4);
        const path: Point[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = bezier(start.x, start.x + reach * 0.16, end.x - reach * 0.42, end.x, t);
          const y = bezier(start.y, origin.y + bow * 1.35, end.y + spread * 8, end.y, t);
          // Une enveloppe par syllabe, nulle aux deux bouts pour garder des attaches nettes.
          const syllable = 0.3 + 0.7 * Math.sin(Math.PI * packets * t + index * 1.7 - phase * 0.35) ** 2;
          const envelope = Math.sin(Math.PI * t) ** 0.9 * syllable;
          path.push({
            x,
            y: y + amplitude * envelope * Math.sin(2 * Math.PI * turns * t - phase * 2 + index),
          });
        }
        const drawn = stage === "loading" ? Math.max(4, Math.round((progress / 100) * steps)) : steps;
        const stroke = (from: number, until: number, width: number, alpha: number) => {
          ctx!.beginPath();
          for (let i = Math.max(0, from); i <= Math.min(steps, until); i++) {
            if (i === Math.max(0, from)) ctx!.moveTo(path[i].x, path[i].y);
            else ctx!.lineTo(path[i].x, path[i].y);
          }
          ctx!.lineWidth = width;
          ctx!.strokeStyle = `rgba(${tints[tint]},${alpha * strength})`;
          ctx!.stroke();
        };
        ctx!.lineCap = "round";
        ctx!.lineJoin = "round";
        if (drawn < steps) stroke(0, steps, 1, 0.22);
        stroke(0, drawn, 6, 0.07 + voice * 0.08);
        stroke(0, drawn, target === to ? 2.3 : 1.5, 0.86);
        if (!still.matches && (working || stage === "speaking")) {
          const place = (phase * 0.28 + index * 0.137) % 1.2;
          const head = Math.round((stage === "speaking" ? 1.1 - place : place) * steps);
          stroke(head - 12, head, 3.4, 0.95);
        }
      });
    }

    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      const { stage, level, busy } = live.current;
      const quiet = stage === "off" && !busy;
      if (now - last < (quiet ? 32 : 15)) return;
      const elapsed = Math.min((now - last) / 1000, 0.1);
      last = now;
      const wanted = stage === "listening" ? Math.min(1, level * 1.25) : 0;
      voice += (wanted - voice) * 0.22;
      const speed = stage === "listening" ? 2.4 : quiet ? 0.42 : stage === "standby" ? 0.8 : 1.9;
      phase += elapsed * speed;
      paint();
    }
    function run() {
      cancelAnimationFrame(frame);
      if (!still.matches && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }

    redraw.current = () => {
      if (still.matches) paint();
    };
    const resize = new ResizeObserver(measure);
    resize.observe(scene);
    const watch = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      run();
    });
    watch.observe(element);
    still.addEventListener("change", run);
    document.addEventListener("visibilitychange", run);
    void document.fonts?.ready.then(measure);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      watch.disconnect();
      still.removeEventListener("change", run);
      document.removeEventListener("visibilitychange", run);
      redraw.current = undefined;
    };
  }, []);

  return <canvas ref={canvas} className="threads" aria-hidden="true" />;
}
