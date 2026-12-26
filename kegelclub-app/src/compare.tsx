import { useState } from "react";
import { duel, euro } from "../shared/logic.ts";
import { Avatar } from "./live.tsx";
import { dayShort, useClub } from "./ui.tsx";

/** Zwei Spieler nebeneinander. */
export function Compare({ year }: { year: string }) {
  const { s, me } = useClub();
  const [two, setTwo] = useState([me.id]);
  const pick = (id: string) => setTwo(two.includes(id) ? two.filter((x) => x !== id) : [...two.slice(0, 1), id]);
  const name = (id: string) => s.members.find((m) => m.id === id)?.name ?? "";
  const [a, b] = two, d = a && b ? duel(s, [a, b], year) : null;
  return (
    <div className="versus">
      <div className="chips" role="group" aria-label="Zwei Spieler wählen">{s.members.filter((m) => m.active).map((m) => <button type="button" key={m.id} aria-pressed={two.includes(m.id)} onClick={() => pick(m.id)}>{m.name}</button>)}</div>
      {!d ? <p className="hint">{a ? `Tippe auf einen Namen, um ihn mit ${name(a)} zu vergleichen.` : "Tippe auf zwei Namen."}</p> : <div key={`${a}${b}${year}`} className="duel">
        <p className="heads"><span><Avatar id={a!} big /><b>{name(a!)}</b></span><i>gegen</i><span><Avatar id={b!} big /><b>{name(b!)}</b></span></p>
        <dl>{d.map((row) => <div key={row.label}>
          <dt>{row.label}</dt>
          {row.sides.map((x, i) => <dd key={i} className={i ? "b" : "a"}><span className="sr">{name(two[i]!)}: </span><b>{row.format === "euro" ? euro(x.value) : row.format === "%" ? `${x.value} %` : row.format === "text" ? x.note || "Keine" : x.value}</b>
            {x.note && row.format !== "text" && <small>{row.format === "euro" ? dayShort(x.note) : x.note}</small>}
            {row.format === "text" ? !!x.value && <small>{x.value} mal</small> : <span className="track"><i style={{ width: `${(x.value / Math.max(1, row.sides[0].value, row.sides[1].value)) * 100}%` }} /></span>}</dd>)}
        </div>)}</dl></div>}
    </div>
  );
}
