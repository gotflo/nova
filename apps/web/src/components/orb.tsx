"use client";
import { useEffect, useRef } from "react";

const heights = [6, 16, 32, 20, 44, 68, 46, 22, 38, 53, 28, 16, 6];

export function Wave({ small = false }: { small?: boolean }) {
  return (
    <svg
      viewBox="0 0 104 74"
      fill="none"
      stroke="currentColor"
      strokeWidth={small ? 5 : 4}
      strokeLinecap="round"
      aria-hidden="true"
    >
      {heights.map((h, i) => (
        <path key={i} d={`M${4 + i * 8} ${37 - h / 2}v${h}`} />
      ))}
    </svg>
  );
}

// Des méridiens incurvés composent les reflets. Le dessin est mis en cache par le navigateur.
function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const tau = Math.PI * 2;
  const { sin, cos, sqrt, pow } = Math;
  ctx.setTransform(3, 0, 0, 3, 540, 540);
  ctx.clearRect(-180, -180, 360, 360);
  let seed = 927;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const circle = (radius: number) => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, tau);
  };
  const glaze = (x: number, y: number, r: number, stops: string[]) => {
    const color = ctx.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach((s, i) => color.addColorStop(i / (stops.length - 1), s));
    ctx.fillStyle = color;
    ctx.fillRect(-180, -180, 360, 360);
  };

  ctx.save();
  circle(128);
  ctx.clip();
  glaze(-25, -18, 225, ["#04383e", "#044348", "#0a666c", "#2e9992", "#baf3d3"]);
  glaze(54, -105, 125, ["#fffad1", "#99e2bcce", "#54edcf44", "#81ffe100"]);
  glaze(-95, -70, 110, ["#88e5d2", "#06b4af97", "#3fb2a000"]);
  glaze(70, 118, 124, ["#fffbd7", "#f3c77cc4", "#00827600"]);
  glaze(-59, 88, 97, ["#24c3bdcc", "#00b3af00"]);
  glaze(0, 0, 136, ["#02313c", "#013b44cc", "#04414333", "#99ffef33"]);
  ctx.globalCompositeOperation = "screen";
  for (let layer = 0; layer < 9; layer++) {
    const gold = layer === 1 || layer === 4 || layer === 8;
    ctx.save();
    ctx.rotate([0.2, -0.6, 0.8, 2.5, 2.85, 3.6, -1.76, 4.95, 0.38][layer]);
    for (let j = 0; j < 58; j++) {
      const k = j / 57;
      ctx.strokeStyle = gold
        ? `rgba(255,194,83,${0.09 + 0.32 * pow(k, 5)})`
        : `rgba(105,255,245,${0.06 + 0.19 * pow(k, 3)})`;
      ctx.lineWidth = 0.32 + k * 0.23;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const t = -1 + i / 100;
        const x = 128 * t;
        const envelope = sqrt(Math.max(0, 1 - t * t));
        const y = envelope * (86 + 38 * k + (27 - 15 * k) * sin((3 + k * 2) * t + layer * 2 + k * 3));
        if (!i) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  for (let i = 0; i < 3100; i++) {
    const angle = rand() * tau;
    const r = 45 + sqrt(rand()) * 84;
    ctx.fillStyle = `rgba(255,254,213,${rand() * 0.6})`;
    ctx.beginPath();
    ctx.arc(cos(angle) * r, sin(angle) * r, rand() ** 4 * 0.9 + 0.09, 0, tau);
    ctx.fill();
  }
  ctx.restore();

  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 130 + i * 1.9, 127 + i * 0.25, i * 1.07, 0, tau);
    ctx.lineWidth = i % 4 === 0 ? 0.85 : 0.5;
    ctx.strokeStyle = i % 3 === 0 ? "#c39048a1" : "#298f905c";
    ctx.stroke();
  }
  circle(128);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "#f1ffefcd";
  ctx.stroke();
  for (let i = 0; i < 340; i++) {
    const a = rand() * tau;
    const r = 129 + rand() ** 2 * 48;
    ctx.beginPath();
    ctx.arc(cos(a) * r, sin(a) * r, 0.16 + rand() ** 4 * 1.28, 0, tau);
    ctx.fillStyle = i % 4 ? "#cc953f88" : "#0e87868c";
    ctx.fill();
  }
}

export function Orb({ stage, level }: { stage: string; level: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paint(canvas.current);
  }, []);
  return (
    <div className="art" aria-hidden="true" data-stage={stage}>
      <svg className="ribbons" preserveAspectRatio="none" viewBox="0 0 900 320" fill="none">
        {Array.from({ length: 44 }, (_, i) => (
          <path
            key={i}
            stroke="currentColor"
            strokeWidth=".75"
            opacity={0.48 - i / 135}
            d={`M0 ${225 + i * 1.3} C300 ${360 - i * 5},355 ${60 + i * 5.6},540 ${150 + i * 1.75} S730 ${300 - i * 5.3},920 ${85 + i * 1.3}`}
          />
        ))}
        {Array.from({ length: 16 }, (_, i) => (
          <path
            key={i}
            stroke="#d09a44"
            strokeWidth=".85"
            opacity={0.65 - i / 34}
            d={`M90 ${160 - i} C320 ${115 + i * 5},370 ${330 - i * 2},515 ${200 - i * 4} S725 ${54 + i * 5},920 ${190 + i * 2}`}
          />
        ))}
      </svg>
      <div className="orb-frame">
        <div className="orb" style={{ transform: `scale(${1 + level * 0.11})` }}>
          <canvas ref={canvas} width="1080" height="1080" />
          <Wave />
        </div>
      </div>
    </div>
  );
}
