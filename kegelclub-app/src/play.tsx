import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { euro } from "../shared/logic.ts";
import { BALL, LANE, fallen, isKranz, roll, setUp, settled, step, type World } from "./game.ts";
import { pinShape } from "./live.tsx";
import { useClub } from "./ui.tsx";

const THROWS = 10, FAR = 1.1;
/** Fluchtpunkt-Darstellung: weiter hinten wird kleiner. */
function view(width: number, height: number) {
  const k = width / 108, floor = height - 34, depth = height - 92, end = 1 - 1 / (1 + FAR);
  const size = (y: number) => 1 / (1 + (FAR * y) / LANE.length);
  return {
    k, size,
    at: (x: number, y: number) => ({ x: width / 2 + (x - 50) * size(y) * k, y: floor - ((1 - size(y)) / end) * depth }),
    back: (px: number, py: number) => {
      const s = Math.max(0.3, 1 - ((floor - py) / depth) * end);
      return { x: 50 + (px - width / 2) / (s * k), y: ((1 / s - 1) * LANE.length) / FAR };
    },
  };
}

export function Game() {
  const { s, me, save } = useClub();
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World>(setUp());
  const aim = useRef<{ angle: number; power: number } | null>(null);
  const phase = useRef<"warten" | "zielen" | "rollen" | "stehen">("warten");
  const [score, setScore] = useState<number[]>([]);
  const [text, setText] = useState("");
  const finish = useRef<() => void>(() => {});
  const over = score.length >= THROWS, total = score.reduce((n, x) => n + x, 0);
  const best = s.scores.find((x) => x.member_id === me.id)?.best ?? 0;
  const gutters = score.filter((x) => x < 0).length;
  const holz = total + gutters; // -1 steht für einen Wurf in die Gosse
  const gosse = s.penalties.find((p) => p.active && /^gossenball/i.test(p.name));

  finish.current = () => {
    const w = world.current, n = fallen(w), next = [...score, w.ball.gutter && !n ? -1 : n];
    setText(n === 9 ? "Alle Neune!" : isKranz(w) ? "Kranz! Der König steht." : w.ball.gutter && !n ? "Gosse!" : n ? `${n} Holz` : "Daneben");
    setScore(next);
    if (next.length < THROWS) return;
    const points = next.reduce((a, x) => a + Math.max(0, x), 0);
    if (points > best) save("PUT", "score", { points }, "Neue Bestleistung eingetragen");
  };

  useEffect(() => {
    const el = canvas.current!, c = el.getContext("2d")!, body = new Path2D(pinShape);
    let frame = 0, last = performance.now(), swing = 0, rest = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000), w = world.current;
      last = now;
      const width = el.clientWidth, height = el.clientHeight, dpr = Math.min(3, devicePixelRatio || 1);
      if (el.width !== Math.round(width * dpr)) { el.width = Math.round(width * dpr); el.height = Math.round(height * dpr); }
      if (phase.current === "warten") { swing += dt; w.ball.x = 50 + 24 * Math.sin(swing * 1.4); }
      if (phase.current === "rollen") {
        for (let i = 0; i < 10; i++) step(w, dt / 10);
        if (settled(w)) { phase.current = "stehen"; rest = 0; finish.current(); }
      } else if (phase.current === "stehen" && (rest += dt) > 1) { world.current = setUp(w.ball.x); swing = 0; phase.current = "warten"; }
      const v = view(width, height);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, width, height);
      const strip = (x0: number, x1: number, color: string) => {
        const a = v.at(x0, -30), b = v.at(x1, -30), d = v.at(x1, LANE.length), e = v.at(x0, LANE.length);
        c.fillStyle = color; c.beginPath(); c.moveTo(a.x, a.y + 30); c.lineTo(b.x, b.y + 30); c.lineTo(d.x, d.y); c.lineTo(e.x, e.y); c.fill();
      };
      strip(0, 100, "#24190f");
      for (let i = 0; i < 12; i++) strip(8 + i * 7, 15 + i * 7, i % 2 ? "#7d5735" : "#76512f");
      if (aim.current && phase.current === "zielen") {
        const { angle, power } = aim.current, far = 26 + power * 60;
        c.fillStyle = "#ead9ae";
        for (let d = 14; d < far; d += 9) { const p = v.at(w.ball.x + Math.sin(angle) * d, Math.cos(angle) * d); c.beginPath(); c.arc(p.x, p.y, 3.4 * v.size(d), 0, 7); c.fill(); }
      }
      const ball = () => {
        const p = v.at(w.ball.x, w.ball.y), r = BALL * v.size(w.ball.y) * v.k, turn = w.ball.y / BALL;
        c.fillStyle = "#b0402f"; c.beginPath(); c.arc(p.x, p.y - r * 0.7, r, 0, 7); c.fill();
        c.fillStyle = "#0a0a0a";
        for (const q of [-0.35, 0.35]) if (Math.cos(turn) > -0.2) { c.beginPath(); c.arc(p.x + q * r, p.y - r * 0.7 - Math.sin(turn) * r * 0.6, r * 0.13, 0, 7); c.fill(); }
      };
      let drawn = w.ball.gone;
      for (const p of [...w.pins].sort((a, b) => b.y - a.y)) {
        if (!drawn && w.ball.y > p.y) { ball(); drawn = true; }
        const q = v.at(p.x, p.y), z = (25 * v.size(p.y) * v.k) / 44;
        c.save(); c.translate(q.x, q.y); c.rotate((p.vx < 0 || (p.vx === 0 && p.x < 50) ? -1 : 1) * p.tilt * 1.45); c.scale(z, z); c.translate(-10, -43);
        c.globalAlpha = 1 - p.tilt * 0.45; c.fillStyle = "#ead9ae"; c.fill(body);
        c.strokeStyle = "#b0402f"; c.lineWidth = 1.8; c.beginPath(); c.moveTo(7.3, 10.5); c.lineTo(12.7, 10.5); c.moveTo(7.2, 13.5); c.lineTo(12.8, 13.5); c.stroke(); c.restore();
      }
      if (!drawn) ball();
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const target = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), p = view(box.width, box.height).back(e.clientX - box.left, e.clientY - box.top);
    const dx = p.x - world.current.ball.x;
    aim.current = p.y < 12 ? null : { angle: Math.max(-0.5, Math.min(0.5, Math.atan2(dx, p.y))), power: Math.min(1, Math.hypot(dx, p.y) / 150) };
  };
  const release = () => {
    if (phase.current !== "zielen") return;
    const a = aim.current;
    aim.current = null;
    if (!a) { phase.current = "warten"; return; }
    // Je kräftiger der Wurf, desto ungenauer.
    roll(world.current, a.angle + (Math.random() - 0.5) * (0.06 + 0.1 * a.power ** 2), 120 + 130 * a.power);
    phase.current = "rollen"; setText("");
  };
  const key = (e: KeyboardEvent) => {
    const turn = e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0, fire = e.key === " " || e.key === "Enter";
    if ((!turn && !fire) || over) return;
    e.preventDefault();
    if (phase.current === "warten") { phase.current = "zielen"; aim.current = { angle: 0, power: 0.6 }; }
    if (phase.current !== "zielen") return;
    if (fire && !e.repeat) release(); else aim.current = { angle: Math.max(-0.5, Math.min(0.5, (aim.current?.angle ?? 0) + turn)), power: 0.6 };
  };

  return (
    <div className="game">
      <p className="board"><span><b>{over ? "Fertig" : `Wurf ${score.length + 1}`}</b>{!over && ` von ${THROWS}`}</span><span><b>{holz}</b> Holz</span></p>
      <div className="lane">
        <canvas ref={canvas} tabIndex={0} role="application" aria-label="Kegelbahn. Pfeiltasten zielen, Leertaste wirft."
          onPointerDown={(e) => { if (over || phase.current !== "warten") return; e.currentTarget.setPointerCapture(e.pointerId); phase.current = "zielen"; target(e); }}
          onPointerMove={(e) => { if (phase.current === "zielen" && e.buttons) target(e); }} onPointerUp={release}
          onPointerCancel={() => { if (phase.current === "zielen") { phase.current = "warten"; aim.current = null; } }} onKeyDown={key} />
        <p className="call" role="status">{text}</p>
      </div>
      <ol className="throws" aria-label="Deine Würfe">{Array.from({ length: THROWS }, (_, i) => <li key={i} className={score[i] === 9 ? "nine" : ""}>{score[i] === undefined ? "" : score[i]! < 0 ? "G" : score[i]}</li>)}</ol>
      {over ? <>
        <p>{holz} Holz.{gutters > 0 && ` ${gutters === 1 ? "Eine Gosse" : `${gutters} Gossen`} dabei${gosse ? `, in echt wären das ${euro(gutters * gosse.cents)}` : ""}.`} {holz >= best && holz > 0 ? "Das ist deine Bestleistung." : `Deine Bestleistung: ${best} Holz.`}</p>
        <button type="button" className="primary" onClick={() => { setScore([]); setText(""); }}>Noch einmal</button>
      </> : <p className="hint">Halte die Bahn gedrückt, wenn die Kugel richtig liegt. Ziehe dann zum Ziel und lass los. Weit ziehen heißt mehr Kraft, aber weniger Genauigkeit.</p>}
    </div>
  );
}
