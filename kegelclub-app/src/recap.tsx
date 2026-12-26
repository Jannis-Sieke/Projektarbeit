import { useRef, useState, type ReactNode } from "react";
import { duel, euro, recap, today } from "../shared/logic.ts";
import { seenIds, setSeen } from "./once.ts";
import { Avatar, Bubbles, Faces } from "./live.tsx";
import { useLastFined } from "./pay.tsx";
import { Dialog, dayLong, dayShort, useClub } from "./ui.tsx";

const fines = (n: number) => (n === 1 ? "1 Strafe" : `${n} Strafen`);
const join = (n: string[]) => (n.length > 2 ? `${n[0]} und ${n.length - 1} weitere` : n.join(" und "));

/** Hinweis auf der Startseite: ab dem Tag nach dem Abend, zwei Wochen lang, bis man ihn angesehen hat. */
export function RecapCard() {
  const { me, open } = useClub();
  const last = useLastFined().at(-1), key = `rueckblick-${me.id}`;
  const [, again] = useState(0);
  const ago = last ? (Date.parse(today()) - Date.parse(last.starts_at.slice(0, 10))) / 864e5 : 0;
  if (!last || ago < 1 || ago > 14 || seenIds(key)?.includes(last.id)) return null;
  const show = () => { setSeen(key, [...(seenIds(key) ?? []), last.id].slice(-20)); again((n) => n + 1); open({ type: "recap", eventId: last.id }); };
  return (
    <section className="recap-card"><Bubbles n={8} />
      <h2>Der Abend im Rückblick</h2>
      <p>Wer war Strafenkönig, und wo landest du?</p>
      <button type="button" className="primary" onClick={show}>Rückblick starten</button>
    </section>
  );
}

/** Karten zum Durchwischen, alles aus den eingetragenen Strafen berechnet. */
export function RecapSheet({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const { s, me } = useClub();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const ev = s.events.find((e) => e.id === eventId)!, r = recap(s, eventId, me.id);
  const name = (id: string) => (id === me.id ? "Du" : s.members.find((m) => m.id === id)?.name ?? "");
  const diff = r.before === null ? 0 : r.total - r.before;
  const cards: [string, ReactNode][] = [
    ["abend", <><h3>{dayLong(ev.starts_at)}</h3><strong className="huge-num">{euro(r.total)}</strong>
      <p>{r.count ? `aus ${fines(r.count)}, ` : ""}{r.payers === 1 ? "eine Person zahlt" : `${r.payers} zahlen`}</p>
      {r.before !== null && <p className="soft">{diff ? `${euro(Math.abs(diff))} ${diff > 0 ? "mehr" : "weniger"} als beim Abend davor` : "Genauso viel wie beim Abend davor"}</p>}</>],
    ["koenig", <><h3>{r.kings.length > 1 ? "Geteilte Krone" : "Strafenkönig des Abends"}</h3>
      <span className="crowned"><svg viewBox="0 0 48 30" aria-hidden="true"><path d="M3 27 1 7l12 9L24 2l11 14 12-9-2 20Z" /></svg>{r.kings.length > 1 ? <Faces of={r.kings.map((id) => ({ id }))} max={4} /> : <Avatar id={r.kings[0]!} huge />}</span>
      <strong>{join(r.kings.map(name))}</strong><p>{euro(r.top)}{r.kings.length > 1 && " pro Person"}</p></>],
  ];
  if (r.often) cards.push(["oft", <><h3>Häufigste Strafe</h3><strong className="huge-num">{r.often.qty}×</strong><strong>{r.often.label}</strong><p>{r.often.ids.length > 1 ? "Am öftesten: " : ""}{join(r.often.ids.map(name))}, {r.often.most} mal</p></>]);
  if (r.shot) cards.push(["wurf", <><h3>Wurf des Abends</h3><Avatar id={r.shot.id} huge /><strong>{name(r.shot.id)}</strong><p>{r.shot.label}</p><p className="soft">Hat zusammen {euro(r.shot.cents)} in die Kasse gebracht</p></>]);
  cards.push(["du", <><h3>Und du?</h3><Avatar id={me.id} huge />{r.mine ? <><strong className="huge-num">{euro(r.mine.total)}</strong><p>Platz {r.mine.place} von {r.payers}{r.mine.count ? `, ${fines(r.mine.count)}` : ""}</p><p className="soft">Im Schnitt waren es {euro(r.average)}</p></> : <><strong>Ohne Strafe</strong><p>Für diesen Abend steht bei dir nichts.</p></>}</>]);
  const go = (i: number) => box.current!.scrollTo({ left: i * box.current!.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const end = at === cards.length - 1;
  return (
    <Dialog title="Rückblick" onClose={onClose}>
      <div className="cards" ref={box} role="group" aria-label="Karten zum Durchwischen" tabIndex={0} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {cards.map(([id, body], i) => <article key={id} className={i === at ? `${id} on` : id} aria-label={`Karte ${i + 1} von ${cards.length}`}>{body}</article>)}
      </div>
      <p className="dots" aria-hidden="true">{cards.map(([id], i) => <i key={id} className={i === at ? "on" : ""} />)}</p>
      <div className="submit">{at > 0 && <button type="button" onClick={() => go(at - 1)}>Zurück</button>}
        <button type="button" className="primary" onClick={(e) => (end ? e.currentTarget.closest("dialog")!.close() : go(at + 1))}>{end ? "Fertig" : "Weiter"}</button></div>
    </Dialog>
  );
}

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
