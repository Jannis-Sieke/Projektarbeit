import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import logo from "./logo.webp";
import type { Bar } from "../shared/logic.ts";
import type { EntryKind, Member, State, Status } from "../shared/types.ts";

export type Sheet =
  | { type: "fine"; eventId?: string }
  | { type: "booking"; memberId?: string; kind?: EntryKind }
  | { type: "member"; id: string }
  | { type: "event"; id?: string }
  | { type: "editMember"; id?: string }
  | { type: "penalty"; id?: string }
  | { type: "settle"; eventId: string }
  | { type: "slip"; eventId: string }
  | { type: "profile"; welcome?: boolean }
  | { type: "invite" }
  | { type: "pay" }
  | { type: "recap"; eventId: string }
  | { type: "dev" }
  | { type: "club" };

export interface Ctx {
  s: State; me: Member; writer: boolean; /** Darf Strafen eintragen. */ fines: boolean; /** Darf Zahlungen prüfen und buchen. */ cash: boolean; /** Darf die Essensliste kopieren. */ meals: boolean; admin: boolean;
  open: (sheet: Sheet | null) => void;
  reload: () => Promise<void>;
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
export const dayMonth = (d: string) => df({ day: "numeric", month: "long" }).format(asDate(d));
export const dayParts = (d: string) => ({ day: df({ day: "numeric" }).format(asDate(d)), month: df({ month: "short" }).format(asDate(d)) });

export function Dialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : undefined} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label={title}>
      <div className="sheet">
        <header><h2>{title}</h2><button type="button" className="icon" aria-label="Schließen" onClick={() => ref.current!.close()}><Icon d="M6 6l12 12M18 6L6 18" /></button></header>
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

/** Betrag für ein Eingabefeld, ohne Eurozeichen. */
export const plain = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
export const Icon = ({ d }: { d: string }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={d} pathLength={1} /></svg>;
/** Stift zum Bearbeiten, spart in Listen das wiederholte Wort. */
export const EditButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="icon" aria-label={label} title={label} onClick={onClick}><Icon d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" /></button>
);

/** Kopf einer Seite: Titel links, Aktionen rechts. */
export const Top = ({ title, children }: { title: string; children?: ReactNode }) => <header className="top"><h1>{title}</h1>{children}</header>;

export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function MemberPicker({ picked, onChange, present, legend = "Wer?" }: { picked: string[]; onChange: (ids: string[]) => void; present?: string[]; legend?: string }) {
  const { s } = useClub();
  const active = s.members.filter((m) => m.active);
  const has = (id: string) => picked.includes(id);
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="chips">
        {active.map((m) => (
          <button type="button" key={m.id} aria-pressed={has(m.id)} onClick={() => onChange(has(m.id) ? picked.filter((x) => x !== m.id) : [...picked, m.id])}>{m.name}</button>
        ))}
      </div>
      <p className="helpers">
        {present && present.length < active.length && <button type="button" className="link" onClick={() => onChange(present)}>Anwesende</button>}
        <button type="button" className="link" onClick={() => onChange(active.map((m) => m.id))}>Alle</button>
        <button type="button" className="link" onClick={() => onChange(active.filter((m) => !has(m.id)).map((m) => m.id))}>Umkehren</button>
        <button type="button" className="link" onClick={() => onChange([])}>Leeren</button>
      </p>
    </fieldset>
  );
}

export function Bars({ bars, max = Math.max(1, ...bars.map((b) => b.value)), format, onPick, detail, stacked }: {
  bars: Bar[]; /** Wert eines vollen Balkens. */ max?: number; format: (n: number) => string; onPick?: (id: string) => void; detail?: (b: Bar) => string; /** Balken unter dem Text, für lange Namen. */ stacked?: boolean;
}) {
  return (
    <ul className={stacked ? "bars stacked" : "bars"}>
      {bars.map((b) => {
        const row = <><span className="who">{b.name}</span><span className="track"><i style={{ width: `${(b.value / max) * 100}%` }} /></span><span className="num">{detail && <small>{detail(b)}</small>}{format(b.value)}</span></>;
        return <li key={b.id}>{onPick ? <button type="button" onClick={() => onPick(b.id)}>{row}</button> : <div>{row}</div>}</li>;
      })}
    </ul>
  );
}

export const Badge = ({ status }: { status?: Status }) => (status ? <span className={`badge c${status.color}`}>{status.name}</span> : null);

/** Alle Status eines Mitglieds, in der Reihenfolge der Statusliste. */
export function Badges({ of }: { of: Member }) {
  const { s } = useClub();
  const mine = s.statuses.filter((x) => of.status_ids.includes(x.id));
  return mine.length ? <span className="badges">{mine.map((x) => <Badge key={x.id} status={x} />)}</span> : null;
}

export const Logo = () => <img className="logo" src={logo} width="720" height="720" alt="Clublogo" />;
