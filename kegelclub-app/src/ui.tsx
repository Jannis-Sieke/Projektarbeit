import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Bar } from "../shared/logic.ts";
import type { EntryKind, Member, State } from "../shared/types.ts";

export type Sheet =
  | { type: "fine"; eventId?: string }
  | { type: "booking"; memberId?: string; kind?: EntryKind }
  | { type: "member"; id: string }
  | { type: "event"; id?: string }
  | { type: "editMember"; id?: string }
  | { type: "penalty"; id?: string }
  | { type: "club" };

export interface Ctx {
  s: State; me: Member; writer: boolean; admin: boolean;
  open: (sheet: Sheet | null) => void;
  /** Schickt eine Änderung, lädt neu und meldet das Ergebnis. true bei Erfolg. */
  save: (method: string, path: string, body: unknown, done?: string, undo?: [string, string, unknown]) => Promise<boolean>;
}
export const ClubCtx = createContext<Ctx>(null!);
export const useClub = () => useContext(ClubCtx);

const df = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("de-DE", { ...o, timeZone: "UTC" });
const asDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`);
export const dayLong = (d: string) => df({ weekday: "long", day: "numeric", month: "long" }).format(asDate(d));
export const dayShort = (d: string) => df({ day: "2-digit", month: "2-digit", year: "numeric" }).format(asDate(d));
export const monthName = (d: string) => df({ month: "long", year: "numeric" }).format(asDate(d));
export const dayParts = (d: string) => ({ day: df({ day: "numeric" }).format(asDate(d)), month: df({ month: "short" }).format(asDate(d)) });

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label={title}>
      <div className="sheet">
        <header><h2>{title}</h2><button type="button" className="quiet" onClick={() => ref.current!.close()}>Schließen</button></header>
        {children}
      </div>
    </dialog>
  );
}

/** Formular mit Sperre gegen doppeltes Absenden. */
export function Form({ onSubmit, label, disabled, children, extra }: {
  onSubmit: () => Promise<unknown>; label: string; disabled?: boolean; children: ReactNode; extra?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    try { await onSubmit(); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit}>
      {children}
      <div className="submit">{extra}<button className="primary" disabled={busy || disabled}>{busy ? "Wird gespeichert" : label}</button></div>
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function MemberPicker({ picked, onChange }: { picked: string[]; onChange: (ids: string[]) => void }) {
  const { s } = useClub();
  const active = s.members.filter((m) => m.active);
  const has = (id: string) => picked.includes(id);
  return (
    <fieldset>
      <legend>Wer?</legend>
      <div className="chips">
        {active.map((m) => (
          <button type="button" key={m.id} aria-pressed={has(m.id)} onClick={() => onChange(has(m.id) ? picked.filter((x) => x !== m.id) : [...picked, m.id])}>{m.name}</button>
        ))}
      </div>
      <p className="helpers">
        <button type="button" className="link" onClick={() => onChange(active.map((m) => m.id))}>Alle</button>
        <button type="button" className="link" onClick={() => onChange(active.filter((m) => !has(m.id)).map((m) => m.id))}>Auswahl umkehren</button>
        <button type="button" className="link" onClick={() => onChange([])}>Leeren</button>
      </p>
    </fieldset>
  );
}

export function Bars({ bars, format, onPick, detail }: {
  bars: Bar[]; format: (n: number) => string; onPick?: (id: string) => void; detail?: (b: Bar) => string;
}) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="bars">
      {bars.map((b) => {
        const row = <><span className="who">{b.name}{detail && <small>{detail(b)}</small>}</span><span className="num">{format(b.value)}</span><i style={{ width: `${(b.value / max) * 100}%` }} /></>;
        return <li key={b.id}>{onPick ? <button type="button" onClick={() => onPick(b.id)}>{row}</button> : <div>{row}</div>}</li>;
      })}
    </ul>
  );
}

export function Months({ values, format }: { values: number[]; format: (n: number) => string }) {
  const max = Math.max(1, ...values);
  const top = values.indexOf(Math.max(...values));
  const [sel, setSel] = useState<number | null>(null);
  const names = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const shown = sel ?? top;
  return (
    <div className="months" onPointerLeave={() => setSel(null)}>
      {values.map((v, i) => (
        <button type="button" key={i} aria-label={`${names[i]}: ${format(v)}`} onPointerEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => setSel(i)} className={i === shown ? "on" : ""}>
          <span className="col"><i style={{ height: `${(v / max) * 100}%` }}>{i === shown && v > 0 && <b className={i < 2 ? "left" : i > 9 ? "right" : ""}>{format(v)}</b>}</i></span>
          <span>{names[i]}</span>
        </button>
      ))}
    </div>
  );
}

/** Die neun Kegel in ihrer Aufstellung, hintere Reihen zuerst. */
export function Pins() {
  const rows = [[0], [-1, 1], [-2, 0, 2], [-1, 1], [0]];
  return (
    <svg className="pins" viewBox="0 0 320 210" aria-hidden="true">
      <path d="M128 40h64l128 170H0Z" fill="#fff" opacity=".1" />
      <path d="M160 40v170M144 40 80 210M176 40l64 170" stroke="#fff" opacity=".14" fill="none" />
      {rows.flatMap((row, r) => row.map((x) => {
        const k = 0.62 + r * 0.11;
        return (
          <g key={`${r}${x}`} transform={`translate(${160 + x * (27 + r * 5)} ${84 + r * 28}) scale(${k})`}>
            <ellipse cx="16" cy="0" rx="26" ry="6" fill="#0b1f63" opacity=".45" />
            <path d="M0-92c-9 0-14 7-13 16 1 7 4 11 3 18-2 11-12 18-12 34C-22-10-17-2-12 2h24c5-4 10-12 10-26 0-16-10-23-12-34-1-7 2-11 3-18 1-9-4-16-13-16Z" fill="#fff" />
            <path d="M4-91c4 3 6 8 5 15-1 7-4 11-3 18 2 11 7 18 7 34 0 14-4 22-9 26h8c5-4 10-12 10-26 0-16-10-23-12-34-1-7 2-11 3-18 1-7-3-13-9-15Z" fill="#c9d4f3" />
            <path d="M-12-69h24l-1.500 6h-21Z" fill="#e23b2e" />
            {r === 2 && x === 0 && <path d="M-8-90-11-104l6 5 5-8 5 8 6-5-3 14Z" fill="#e23b2e" />}
          </g>
        );
      }))}
    </svg>
  );
}
