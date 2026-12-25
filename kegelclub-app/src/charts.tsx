import { useState, type PointerEvent } from "react";
import type { ClubEvent, Entry, Member } from "../shared/types.ts";
import { dayParts, dayShort } from "./ui.tsx";

/** Säulen mit Wert an der gewählten oder höchsten Säule. */
export function Columns({ values, names, format }: { values: number[]; names: string[]; format: (n: number) => string }) {
  const max = Math.max(1, ...values), n = values.length;
  const [sel, setSel] = useState<number | null>(null);
  const shown = sel ?? values.indexOf(Math.max(...values));
  return (
    <div className="columns" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }} onPointerLeave={() => setSel(null)}>
      {values.map((v, i) => (
        <button type="button" key={i} aria-label={`${names[i]!.replace("\n", " ")}: ${format(v)}`} onPointerEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => setSel(i)} className={i === shown ? "on" : ""}>
          <span className="col"><i style={{ height: `${(v / max) * 100}%` }}>{i === shown && v > 0 && <b className={i < 2 ? "left" : i > n - 3 ? "right" : ""}>{format(v)}</b>}</i></span>
          <span>{names[i]}</span>
        </button>
      ))}
    </div>
  );
}

/** Kassenstand über die Zeit. Zeigen oder Tippen liest einzelne Tage ab. */
export function Line({ points, format }: { points: { date: string; value: number }[]; format: (n: number) => string }) {
  const [sel, setSel] = useState<number | null>(null);
  if (points.length < 2) return <p className="hint">Der Verlauf erscheint, sobald es an zwei Tagen Geldbewegungen gab.</p>;
  const time = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const t0 = time(points[0]!.date), span = time(points.at(-1)!.date) - t0;
  const low = Math.min(0, ...points.map((p) => p.value)), high = Math.max(1, ...points.map((p) => p.value));
  const x = (i: number) => ((time(points[i]!.date) - t0) / span) * 100;
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100;
  const steps = points.map((p, i) => `${i ? `H${x(i)}V` : `M${x(i)} `}${y(p.value)}`).join("");
  const i = sel ?? points.length - 1, p = points[i]!;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), at = ((e.clientX - box.left) / box.width) * 100;
    setSel(points.reduce((best, _, k) => (Math.abs(x(k) - at) < Math.abs(x(best) - at) ? k : best), 0));
  };
  return (
    <figure className="line">
      <figcaption><b>{format(p.value)}</b> am {dayShort(p.date)}</figcaption>
      <div className="plot" tabIndex={0} role="slider" aria-label="Kassenstand im Verlauf" aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={i} aria-valuetext={`${dayShort(p.date)}: ${format(p.value)}`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setSel(null)}
        onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setSel(Math.max(0, Math.min(points.length - 1, i + d))); } }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`${steps}V${y(0)}H0Z`} className="area" /><path d={`M0 ${y(0)}H100`} className="base" /><path d={steps} className="stroke" />
        </svg>
        <i style={{ left: `${x(i)}%`, top: `${y(p.value)}%` }} />
      </div>
      <p><span>{dayShort(points[0]!.date)}</span><span>{dayShort(points.at(-1)!.date)}</span></p>
    </figure>
  );
}

/** Wer hat an welchem Abend wie viel gesammelt: je kräftiger, desto mehr. */
export function Heat({ members, evenings, fines, was, onPick }: {
  members: Member[]; evenings: ClubEvent[]; fines: Entry[]; was: (event: string, member: string) => boolean; onPick: (id: string) => void;
}) {
  const value = (e: string, m: string) => fines.reduce((n, f) => (f.event_id === e && f.member_id === m ? n + f.cents : n), 0);
  const grid = members.map((m) => ({ m, cells: evenings.map((e) => ({ e, v: value(e.id, m.id), here: was(e.id, m.id) })) }));
  const max = Math.max(1, ...grid.flatMap((r) => r.cells.map((c) => c.v)));
  const short = (c: number) => (c / 100).toLocaleString("de-DE", { maximumFractionDigits: c >= 1000 ? 0 : 1 });
  return (
    <table className="heat">
      <thead><tr><th scope="col"><span className="sr">Spieler</span></th>{evenings.map((e) => { const d = dayParts(e.starts_at); return <th scope="col" key={e.id}>{d.day}.<br />{d.month}</th>; })}</tr></thead>
      <tbody>{grid.map(({ m, cells }) => (
        <tr key={m.id}><th scope="row"><button type="button" onClick={() => onPick(m.id)}>{m.name}</button></th>
          {cells.map(({ e, v, here }) => <td key={e.id} title={`${m.name}, ${dayShort(e.starts_at)}: ${short(v)} €`} className={v || here ? "" : "gone"} style={{ background: v ? `color-mix(in oklab, var(--bar) ${Math.round(12 + (v / max) * 58)}%, var(--bg))` : undefined }}>{v ? short(v) : here ? "0" : <span aria-label="gefehlt">×</span>}</td>)}
        </tr>
      ))}</tbody>
    </table>
  );
}

/** Bierkrug, dessen Füllstand einen Anteil von 0 bis 1 zeigt. */
export function Mug({ share, label }: { share: number; label: string }) {
  const top = 176 - Math.max(0, Math.min(1, share)) * 128;
  return (
    <svg className="mug" viewBox="0 0 190 200" role="img" aria-label={label}>
      <defs><clipPath id="glass"><path d="M22 34h108l-7 146q-1 8-9 8H38q-8 0-9-8Z" /></clipPath></defs>
      <path d="M128 66h18q26 0 26 28v26q0 32-34 34h-14" fill="none" stroke="#f3dfae" strokeWidth="13" strokeLinecap="round" opacity=".9" />
      <path d="M22 34h108l-7 146q-1 8-9 8H38q-8 0-9-8Z" fill="#fff" opacity=".12" />
      <g clipPath="url(#glass)">
        <rect x="10" y={top} width="130" height="200" fill="#c9820f" />
        <rect x="10" y={top} width="26" height="200" fill="#dd9a26" />
        {[[52, 40, 4], [74, 78, 3], [98, 54, 5], [62, 108, 3], [108, 96, 3], [84, 26, 3]].map(([x, d, r]) => <circle key={`${x}`} cx={x} cy={top + d!} r={r} fill="#ffd98a" opacity=".7" />)}
        <rect x="10" y={top - 14} width="130" height="22" fill="#fffaf0" />
        {[20, 42, 64, 86, 108, 128].map((x, i) => <circle key={x} cx={x} cy={top - 12 - (i % 2) * 4} r="14" fill="#fffaf0" />)}
      </g>
      <path d="M54 62l3 104M76 62v104M98 62l-3 104" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".28" />
      <path d="M22 34h108l-7 146q-1 8-9 8H38q-8 0-9-8Z" fill="none" stroke="#f3dfae" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  );
}
