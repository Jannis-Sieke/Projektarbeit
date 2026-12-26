import { useState, type KeyboardEvent } from "react";
import { euro, fineEntries, needsSettle, parseEuro, slipColumns, slipRows, type NewEntry } from "../shared/logic.ts";
import { call } from "./api.ts";
import { Dialog, Form, dayShort, useClub } from "./ui.tsx";

/** Angefangener Zettel. Er liegt auf dem Gerät, damit beim Schließen nichts verloren geht. */
interface Draft { batch: string; count: Record<string, number>; extra: Record<string, string>; away: string[] }
const newBatch = () => crypto.randomUUID().slice(0, 18);

/** Überträgt den Papierzettel eines Abends: Strafen als Zeilen, Spieler als Spalten. */
export function SlipSheet({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const { s, writer, save, open } = useClub();
  const event = s.events.find((e) => e.id === eventId)!, date = event.starts_at.slice(0, 10), key = `zettel-${eventId}`;
  const rows = slipRows(s.penalties), cols = slipColumns(s.members);
  const reply = (id: string) => s.rsvps.find((r) => r.event_id === eventId && r.member_id === id)?.status;
  const [d, setD] = useState<Draft>(() => {
    try { const old = localStorage.getItem(key); if (old) return JSON.parse(old); } catch { /* ohne Speicher einfach leer beginnen */ }
    return { batch: newBatch(), count: {}, extra: {}, away: cols.filter((m) => reply(m.id) === "nein").map((m) => m.id) };
  });
  const [error, setError] = useState("");
  const change = (x: Partial<Draft>) => {
    const next = { ...d, ...x, batch: newBatch() };
    setD(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* siehe oben */ }
  };

  const present = cols.filter((m) => !d.away.includes(m.id)).map((m) => m.id);
  const badExtra = cols.filter((m) => d.extra[m.id]?.trim() && parseEuro(d.extra[m.id]!) === null);
  const entries: NewEntry[] = cols.flatMap((m, i) => {
    const count = Object.fromEntries(rows.map((p) => [p.id, d.count[`${p.id}|${m.id}`] ?? 0]));
    const cents = parseEuro(d.extra[m.id] ?? "");
    return [
      ...fineEntries({ who: [m.id], present, penalties: rows, count, royal: false, eventId, date, batch: `${d.batch}-${i}` }),
      ...(cents ? [{ id: `${d.batch}-${i}-extra`, kind: "strafe" as const, member_id: m.id, event_id: eventId, penalty_id: null, label: "Zusätzliche Strafen", qty: 1, cents, date, cause_id: null, group_id: null }] : []),
    ];
  });
  const sum = (id?: string) => entries.reduce((n, e) => (!id || e.member_id === id ? n + e.cents : n), 0);
  const booked = s.entries.reduce((n, e) => (e.kind === "strafe" && e.event_id === eventId ? n + e.cents : n), 0);

  const submit = async () => {
    setError("");
    try {
      const status = (id: string) => (d.away.includes(id) ? "nein" : "ja");
      await Promise.all(cols.filter((m) => reply(m.id) !== status(m.id)).map((m) => call("PUT", `rsvps/${eventId}`, { member_id: m.id, status: status(m.id) })));
    } catch (e) { setError((e as Error).message); return; }
    if (!(await save("POST", "entries", { entries }, "Zettel eingetragen"))) return;
    try { localStorage.removeItem(key); } catch { /* siehe oben */ }
    if (writer && needsSettle(s, event)) open({ type: "settle", eventId }); else onClose();
  };
  // Enter und Pfeiltasten springen in der Spalte, damit man Spieler für Spieler tippen kann.
  const move = (e: KeyboardEvent<HTMLTableElement>) => {
    const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" || e.key === "Enter" ? 1 : 0;
    const at = (e.target as HTMLElement).dataset.cell?.split("|").map(Number);
    if (!step || !at) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLInputElement>(`[data-cell="${at[0]! + step}|${at[1]}"]`)?.focus();
  };

  return (
    <Dialog wide title={`Strafenzettel vom ${dayShort(date)}`} onClose={onClose}>
      <Form onSubmit={submit} label={entries.length ? `${euro(sum())} eintragen` : "Eintragen"} disabled={!entries.length || !!badExtra.length || !present.length}>
        <p className="hint">Tippe die Anzahl der Striche ein. Wer gefehlt hat: auf den Namen tippen. Dein Stand bleibt auf diesem Gerät gespeichert.</p>
        {booked > 0 && <p className="warn">Für diesen Abend sind schon {euro(booked)} eingetragen. Der Zettel kommt dazu.</p>}
        <div className="slip"><table onKeyDown={move}>
          <thead><tr><th scope="col"><span className="sr">Strafe</span></th>{cols.map((m) => {
            const away = d.away.includes(m.id);
            return <th scope="col" key={m.id}><button type="button" aria-pressed={away} aria-label={`${m.name} hat gefehlt`} onClick={() => change({ away: away ? d.away.filter((x) => x !== m.id) : [...d.away, m.id] })}>{m.name}<small>{away ? "fehlt" : ""}</small></button></th>;
          })}</tr></thead>
          <tbody>
            {rows.map((p, r) => <tr key={p.id}><th scope="row">{p.name}<small>{euro(p.cents)}</small></th>{cols.map((m, c) => {
              const k = `${p.id}|${m.id}`;
              return <td key={m.id} className={d.away.includes(m.id) ? "gone" : ""}><input data-cell={`${r}|${c}`} aria-label={`${p.name}, ${m.name}`} inputMode="numeric" autoComplete="off" maxLength={2} value={d.count[k] || ""}
                onFocus={(e) => e.target.select()} onChange={(e) => change({ count: { ...d.count, [k]: Number(e.target.value.replace(/\D/g, "")) } })} /></td>;
            })}</tr>)}
            <tr className="extra"><th scope="row">Zusätzliche Strafen<small>Betrag in Euro</small></th>{cols.map((m, c) => (
              <td key={m.id} className={d.away.includes(m.id) ? "gone" : ""}><input data-cell={`${rows.length}|${c}`} aria-label={`Zusätzliche Strafen, ${m.name}, in Euro`} aria-invalid={badExtra.includes(m)} inputMode="decimal" autoComplete="off" maxLength={7} value={d.extra[m.id] ?? ""}
                onFocus={(e) => e.target.select()} onChange={(e) => change({ extra: { ...d.extra, [m.id]: e.target.value } })} /></td>))}</tr>
          </tbody>
          <tfoot><tr><th scope="row">Summe</th>{cols.map((m) => <td key={m.id} className="num">{sum(m.id) ? (sum(m.id) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2 }) : ""}</td>)}</tr></tfoot>
        </table></div>
        {!!badExtra.length && <p className="warn">Bitte Beträge so eingeben: 12,50. Das betrifft {badExtra.map((m) => m.name).join(", ")}.</p>}
        {error && <p className="warn" role="alert">{error}</p>}
      </Form>
    </Dialog>
  );
}
