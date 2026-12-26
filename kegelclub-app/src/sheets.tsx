import { useMemo, useState } from "react";
import { balances, byPenalty, canCash, canFine, euro, fineEntries, parseEuro, pastEvenings, penaltiesIn, present, today, hasDues } from "../shared/logic.ts";
import type { Entry, EntryKind, EventKind, Penalty, Scope } from "../shared/types.ts";
import { call } from "./api.ts";
import { Columns } from "./charts.tsx";
import { DevSheet } from "./dev.tsx";
import { Avatar, Throw, pinsFor } from "./live.tsx";
import { PaySheet } from "./pay.tsx";
import { RecapSheet } from "./recap.tsx";
import { InviteSheet, PhotoPicker, ProfileSheet } from "./profile.tsx";
import { SlipSheet } from "./slip.tsx";
import { SettleSheet } from "./settle.tsx";
import { Badges, Bars, Choice, Dialog, Field, Form, MemberPicker, dayParts, dayShort, monthName, useClub, type Sheet, plain } from "./ui.tsx";


const freshBatch = () => crypto.randomUUID().slice(0, 18);
const payers: Record<Scope, string> = { einer: "", andere: "zahlen die anderen", alle: "zahlen alle" };

function FineSheet({ eventId, onClose }: { eventId?: string; onClose: () => void }) {
  const { s, save } = useClub();
  const now = today();
  // Vorauswahl: der jüngste Termin, der heute oder früher war.
  const past = s.events.filter((e) => !e.cancelled && e.starts_at.slice(0, 10) <= now).reverse().slice(0, 12);
  const [ev, setEv] = useState(eventId ?? past[0]?.id ?? "");
  const [who, setWho] = useState<string[]>([]);
  const [count, setCount] = useState<Record<string, number>>({});
  const [royal, setRoyal] = useState(false);
  const [query, setQuery] = useState("");
  const [done, setDone] = useState("");
  const [fell, setFell] = useState(0);
  // Die ID bleibt bei einem erneuten Versuch gleich, damit nichts doppelt gebucht wird.
  const [batch, setBatch] = useState(freshBatch);
  const list = useMemo(() => s.penalties.filter((p) => p.active).sort((a, b) => a.cents - b.cents || a.name.localeCompare(b.name, "de")), [s.penalties]);
  const often = useMemo(() => {
    const n = new Map<string, number>();
    // Gezählt werden Vorfälle, nicht Zahler: sonst stünde ein Kranz für alle immer oben.
    for (const e of s.entries) if (e.penalty_id && !e.cause_id) n.set(e.penalty_id, (n.get(e.penalty_id) ?? 0) + e.qty);
    return list.filter((p) => n.has(p.id)).sort((a, b) => n.get(b.id)! - n.get(a.id)!).slice(0, 6);
  }, [list, s.entries]);
  const here = present(s, ev);
  const date = s.events.find((e) => e.id === ev)?.starts_at.slice(0, 10) ?? now;
  const entries = fineEntries({ who, present: here, penalties: list, count, royal, eventId: ev, date, batch });
  const total = entries.reduce((n, e) => n + e.cents, 0);
  const touch = () => { setDone(""); setBatch(freshBatch()); };
  const add = (id: string, d: number) => { touch(); setCount((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) })); };
  const picked = list.filter((p) => count[p.id]);

  const submit = async () => {
    if (await save("POST", "entries", { entries })) {
      const names = who.map((m) => s.members.find((x) => x.id === m)!.name);
      setDone(`Eingetragen für ${names.length > 3 ? `${names.length} Personen` : names.join(", ")}: ${euro(total)}`);
      setFell(pinsFor(picked.map((p) => p.name)));
      setWho([]); setCount({}); setQuery(""); setBatch(freshBatch());
    }
  };
  const tile = (p: Penalty) => (
    <div key={p.id} className={count[p.id] ? "on" : ""}>
      <button type="button" onClick={() => add(p.id, 1)} aria-label={`${p.name} hinzufügen`}><b>{p.name}</b><span>{euro(p.cents * (royal ? 2 : 1))}{payers[p.scope] && `, ${payers[p.scope]}`}</span></button>
      {!!count[p.id] && <button type="button" className="minus" onClick={() => add(p.id, -1)} aria-label={`${p.name} verringern`}>{count[p.id]}×<span aria-hidden="true">−</span></button>}
    </div>
  );
  const found = query.trim() ? list.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())) : null;
  const prices = [...Map.groupBy(list, (p) => p.cents)];
  const group = picked.some((p) => p.scope !== "einer");
  return (
    <Dialog title="Strafen eintragen" onClose={onClose}>
      {!list.length ? <p>Der Strafenkatalog ist noch leer. Leg zuerst unter „Club“ eure Strafen an.</p> : (
        <Form onSubmit={submit} label={total ? `${euro(total)} eintragen` : "Eintragen"} disabled={!entries.length}>
          <Field label="Termin">
            <select id="fine-event" value={ev} onChange={(e) => { touch(); setEv(e.target.value); }}>
              {past.map((e) => <option key={e.id} value={e.id}>{e.title}, {dayShort(e.starts_at)}</option>)}
              <option value="">Ohne Termin, heute</option>
            </select>
          </Field>
          <MemberPicker legend="Wer war es?" picked={who} present={here} onChange={(ids) => { touch(); setWho(ids); }} />
          <label className="switch"><input id="fine-royal" type="checkbox" checked={royal} onChange={(e) => { touch(); setRoyal(e.target.checked); }} /><span><b>Königspartie</b> Alle Strafen zählen doppelt</span></label>
          <fieldset>
            <legend>Wofür?</legend>
            <input id="fine-search" type="search" aria-label="Strafe suchen" placeholder="Strafe suchen" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
            {found ? (found.length ? <div className="fines">{found.map(tile)}</div> : <p className="hint">Keine Strafe gefunden. Unter „Kasse“ kannst du eine Sonderstrafe buchen.</p>) : <>
              {!!often.length && <><h3>Häufig</h3><div className="fines">{often.map(tile)}</div></>}
              <details className="all" open={!often.length || undefined}><summary>Alle {list.length} Strafen</summary>
                {prices.map(([cents, items]) => <div key={cents}><h3>{euro(cents)}</h3><div className="fines">{items.map(tile)}</div></div>)}</details>
            </>}
          </fieldset>
          {done && <Throw fell={fell} />}
          <p className="done" role="status">{done || (picked.length ? `${picked.map((p) => `${count[p.id]}× ${p.name}`).join(", ")}${group && who.length ? `. Es zahlen ${new Set(entries.map((e) => e.member_id)).size} Personen.` : ""}` : "")}</p>
        </Form>
      )}
    </Dialog>
  );
}

const kinds: [EntryKind, string][] = [["zahlung", "Zahlung"], ["beitrag", "Beitrag"], ["strafe", "Sonderstrafe"], ["einnahme", "Einnahme"], ["ausgabe", "Ausgabe"]];
/** Wer welche Art buchen und löschen darf. Der Server prüft dasselbe. */
const mayBook = (k: EntryKind, me: { fines: boolean; cash: boolean; writer: boolean }) =>
  k === "strafe" ? me.fines : k === "zahlung" ? me.cash : me.writer || (me.cash && k !== "beitrag");
const help: Record<EntryKind, string> = {
  zahlung: "Geld von einem Mitglied, das bei PayPal angekommen ist, aber nicht gemeldet wurde. Der offene Betrag sinkt.",
  beitrag: "Fälliger Beitrag. Er steht als offen, bis er bezahlt ist.",
  strafe: "Einmalige Strafe, die nicht im Katalog steht.",
  einnahme: "Geld ohne Bezug zu einem Mitglied, etwa der Startbestand oder eine Spende.",
  ausgabe: "Geld verlässt die Kasse, etwa für Bahnmiete oder Pokale.",
};

function BookingSheet({ memberId, kind: wish = "zahlung", onClose }: { memberId?: string; kind?: EntryKind; onClose: () => void }) {
  const { s, writer, fines, cash, save } = useClub();
  const mine = kinds.filter(([k]) => mayBook(k, { fines, cash, writer })), first = mine.some(([k]) => k === wish) ? wish : mine[0]![0];
  const owed = useMemo(() => balances(s.entries), [s.entries]);
  const open = (id?: string) => Math.max(0, owed.get(id ?? "") ?? 0);
  const preset = (k: EntryKind, id?: string) => (k === "beitrag" && s.club.dues_cents ? plain(s.club.dues_cents) : k === "zahlung" && open(id) ? plain(open(id)) : "");
  const [kind, setKind] = useState<EntryKind>(first);
  const [who, setWho] = useState<string[]>(memberId ? [memberId] : first === "beitrag" ? s.members.filter((m) => m.active).map((m) => m.id) : []);
  const [amount, setAmount] = useState(preset(first, memberId));
  const [touched, setTouched] = useState(false);
  const [label, setLabel] = useState("");
  const [date, setDate] = useState(today());
  const [batch] = useState(() => crypto.randomUUID().slice(0, 18));
  const personal = kind === "zahlung" || kind === "beitrag" || kind === "strafe";
  const cents = parseEuro(amount);
  const month = date ? monthName(date) : "";
  const fallback = kind === "zahlung" ? "Zahlung" : kind === "beitrag" ? `Beitrag ${month}` : "";
  const twice = kind === "beitrag" ? who.filter((id) => hasDues(s.entries, id, date)) : [];

  const change = (k: EntryKind) => { setKind(k); if (!touched) setAmount(preset(k, who[0])); };
  const pick = (ids: string[]) => { setWho(ids); if (!touched && kind === "zahlung") setAmount(ids.length === 1 ? preset(kind, ids[0]) : ""); };
  const submit = async () => {
    const base = { kind, label: label.trim() || fallback, qty: 1, cents, date, event_id: null, penalty_id: null, cause_id: null, group_id: null };
    const entries = personal ? who.map((m) => ({ ...base, id: `${batch}-${s.members.findIndex((x) => x.id === m)}`, member_id: m })) : [{ ...base, id: batch, member_id: null }];
    if (await save("POST", "entries", { entries }, `${kinds.find((k) => k[0] === kind)![1]} über ${euro(cents! * entries.length)} gebucht`)) onClose();
  };
  return (
    <Dialog title="Buchung" onClose={onClose}>
      <Form onSubmit={submit} label="Buchen" disabled={!cents || !date || (personal && !who.length) || !(label.trim() || fallback)}>
        {mine.length > 1 && <Choice label="Art der Buchung" value={kind} options={mine} onChange={change} />}
        <p className="hint">{help[kind]}</p>
        {personal && <MemberPicker picked={who} onChange={pick} />}
        {!!twice.length && <p className="warn">Für {month} schon mit Beitrag belegt: {twice.map((id) => s.members.find((m) => m.id === id)!.name).join(", ")}</p>}
        <div className="two">
          <Field label={personal && who.length > 1 ? "Betrag je Person in Euro" : "Betrag in Euro"} hint={amount && cents === null ? "Bitte so eingeben: 12,50" : undefined}>
            <input id="book-amount" inputMode="decimal" value={amount} onChange={(e) => { setTouched(true); setAmount(e.target.value); }} placeholder="0,00" />
          </Field>
          <Field label="Datum"><input id="book-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Bezeichnung"><input id="book-label" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={fallback || "Zum Beispiel Bahnmiete"} /></Field>
      </Form>
    </Dialog>
  );
}

function MemberSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { s, me, cash, open } = useClub();
  const m = s.members.find((x) => x.id === id)!;
  const own = s.entries.filter((e) => e.member_id === id);
  const saldo = balances(own).get(id) ?? 0;
  const year = today().slice(0, 4);
  const fines = byPenalty(penaltiesIn(own, year), s.penalties);
  const nights = pastEvenings(s.events, "").filter((e) => e.starts_at.slice(0, 10) >= m.joined).slice(-8);
  const perNight = nights.map((e) => own.reduce((n, x) => (x.kind === "strafe" && x.event_id === e.id ? n + x.cents : n), 0));
  return (
    <Dialog title={m.name} onClose={onClose}>
      <p className="ident"><Avatar id={m.id} big />{m.real_name && <span>{m.real_name}</span>}<Badges of={m} /></p>
      {id === me.id && <button type="button" className="wide" onClick={() => open({ type: "profile" })}>Profil bearbeiten</button>}
      <p className="figure"><strong className={saldo > 0 ? "due" : ""}>{euro(Math.abs(saldo))}</strong><span>{saldo > 0 ? "Noch offen" : saldo < 0 ? "Guthaben" : "Alles bezahlt"}</span></p>
      {cash && <button type="button" className="primary wide" onClick={() => open({ type: "booking", memberId: id })}>Zahlung buchen</button>}
      {perNight.some(Boolean) && <><h3>Strafen an den letzten Kegelabenden</h3><Columns values={perNight} names={nights.map((e) => { const d = dayParts(e.starts_at); return `${d.day}.\n${d.month}`; })} format={euro} /></>}
      <h3>Strafen {year}</h3>
      {fines.length ? <Bars stacked bars={fines} format={euro} detail={(b) => `${(b as (typeof fines)[number]).qty}×`} /> : <p className="hint">Noch keine Strafen in diesem Jahr.</p>}
      <h3>Letzte Buchungen</h3>
      <EntryList entries={own.slice(0, 8)} hideName />
    </Dialog>
  );
}

export function EntryList({ entries, hideName, readOnly }: { entries: Entry[]; hideName?: boolean; readOnly?: boolean }) {
  const { s, writer, fines, cash, save } = useClub();
  const name = (id: string | null) => s.members.find((m) => m.id === id)?.name;
  if (!entries.length) return <p className="hint">Noch keine Buchungen.</p>;
  return (
    <ul className="entries">
      {entries.map((e) => {
        const who = hideName ? undefined : name(e.member_id);
        const what = `${e.qty > 1 ? `${e.qty}× ` : ""}${e.label}`;
        const plus = e.kind === "zahlung" || e.kind === "einnahme";
        return (
          <li key={e.id}>
            <span><b>{who ?? what}</b><small>{who ? `${what}, ` : ""}{dayShort(e.date)}</small></span>
            <span className={`num ${plus ? "plus" : ""}`}>{plus ? "+ " : e.kind === "ausgabe" ? "− " : ""}{euro(e.cents)}</span>
            {mayBook(e.kind, { fines, cash, writer }) && !readOnly && <button type="button" className="quiet" aria-label={`${what} ${who ?? ""} löschen`} onClick={() => save("PUT", `entries/${e.id}`, { voided: true }, `${what} gelöscht`, ["PUT", `entries/${e.id}`, { voided: false }])}>Löschen</button>}
          </li>
        );
      })}
    </ul>
  );
}

function EventSheet({ id, onClose }: { id?: string; onClose: () => void }) {
  const { s, save } = useClub();
  const old = s.events.find((e) => e.id === id);
  const lastPlace = s.events.filter((e) => e.kind === "kegeln").at(-1);
  const [newId] = useState(() => crypto.randomUUID());
  const shift = (d: string, days: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + days); return x.toISOString().slice(0, 10); };
  const [times, setTimes] = useState("1");
  const [f, set] = useState(() => old ?? { id: newId, title: "Kegelabend", kind: "kegeln" as EventKind, starts_at: `${lastPlace ? shift(lastPlace.starts_at.slice(0, 10), 28) : today()}T${lastPlace?.starts_at.slice(11) ?? "16:00"}`, place: lastPlace?.place ?? "", note: "", cancelled: 0 });
  const send = async (cancelled: number, msg: string) => {
    const { id: key, ...body } = f;
    const n = old || f.kind !== "kegeln" ? 1 : Number(times);
    for (let i = 0; i < n; i++) {
      const starts_at = `${shift(f.starts_at.slice(0, 10), 28 * i)}${f.starts_at.slice(10)}`;
      if (!(await save("PUT", `events/${key}${i ? `-${i}` : ""}`, { ...body, starts_at, cancelled }, i === n - 1 ? (n > 1 ? `${n} Termine gespeichert` : msg) : undefined))) return;
    }
    onClose();
  };
  const titles: Record<EventKind, string> = { kegeln: "Kegelabend", tour: "Kegeltour", sonstiges: "" };
  return (
    <Dialog title={old ? "Termin bearbeiten" : "Neuer Termin"} onClose={onClose}>
      <Form onSubmit={() => send(f.cancelled, "Termin gespeichert")} label="Speichern" disabled={!f.title.trim() || !f.starts_at}
        extra={old && <button type="button" onClick={() => send(old.cancelled ? 0 : 1, old.cancelled ? "Termin findet wieder statt" : "Termin abgesagt")}>{old.cancelled ? "Findet doch statt" : "Termin absagen"}</button>}>
        <Choice label="Art des Termins" value={f.kind} options={[["kegeln", "Kegelabend"], ["tour", "Kegeltour"], ["sonstiges", "Sonstiges"]]}
          onChange={(kind) => set({ ...f, kind, title: f.title === titles[f.kind] ? titles[kind] : f.title })} />
        <Field label="Titel"><input id="ev-title" maxLength={80} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} /></Field>
        <Field label="Beginn"><input id="ev-start" type="datetime-local" value={f.starts_at} onChange={(e) => set({ ...f, starts_at: e.target.value.slice(0, 16) })} /></Field>
        {!old && f.kind === "kegeln" && <Field label="Wiederholen"><select id="ev-times" value={times} onChange={(e) => setTimes(e.target.value)}>
          <option value="1">Nur dieser Termin</option><option value="3">3 Termine, alle vier Wochen</option><option value="6">6 Termine, alle vier Wochen</option><option value="13">13 Termine, alle vier Wochen (ein Jahr)</option></select></Field>}
        <Field label="Ort"><input id="ev-place" maxLength={120} value={f.place} onChange={(e) => set({ ...f, place: e.target.value })} /></Field>
        <Field label="Notiz"><textarea id="ev-note" rows={3} maxLength={1000} value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} /></Field>
      </Form>
    </Dialog>
  );
}

function EditMemberSheet({ id, onClose }: { id?: string; onClose: () => void }) {
  const { s, me, save } = useClub();
  const [key] = useState(() => id ?? crypto.randomUUID());
  const old = s.members.find((m) => m.id === key);
  const [f, set] = useState(() => old ?? { id: key, name: "", real_name: "", active: 1, joined: today(), slip: 0, birthday: "", email: "", claimed: 0, role: "mitglied" });
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const store = (active: number, msg: string) => save("PUT", `members/${key}`, { name: f.name, real_name: f.real_name, joined: f.joined, slip: f.slip, birthday: f.birthday, email: f.email, active }, msg);
  const newCode = async () => {
    try { setInvite((await call("POST", `members/${key}/code`, {})).code); setCopied(false); setError(""); }
    catch (e) { setError((e as Error).message); }
  };
  const text = `Hallo ${f.name}, hier ist dein Zugang zur Kegelclub-App: ${location.origin}/#einladung-${invite}\nFalls du nach einem Code gefragt wirst: ${invite}`;
  return (
    <Dialog title={old ? old.name : "Neues Mitglied"} onClose={onClose}>
      {old && <PhotoPicker id={old.id} />}
      <Form onSubmit={async () => { const isNew = !old; if (await store(f.active, "Mitglied gespeichert")) { if (isNew) await newCode(); else onClose(); } }} label="Speichern" disabled={!f.name.trim() || !f.joined}
        extra={old && old.id !== me.id && <button type="button" onClick={async () => { if (await store(old.active ? 0 : 1, old.active ? `${old.name} ist jetzt ehemalig` : `${old.name} ist wieder aktiv`)) onClose(); }}>{old.active ? "Austragen" : "Wieder aufnehmen"}</button>}>
        <Field label="Clubname"><input id="mem-name" maxLength={40} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
        <Field label="Vor- und Nachname"><input id="mem-real" maxLength={60} value={f.real_name} onChange={(e) => set({ ...f, real_name: e.target.value })} /></Field>
        <Field label="Geburtstag" hint="Freiwillig. Alle im Club sehen ihn."><input id="mem-birthday" type="date" max={today()} value={f.birthday} onChange={(e) => set({ ...f, birthday: e.target.value })} /></Field>
        <Field label="E-Mail" hint="Freiwillig. Sichtbar nur für Admins und das Mitglied selbst."><input id="mem-email" type="email" maxLength={120} autoComplete="off" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field>
        <p className="hint">Status und Rechte legt nur der Entwickler fest.</p>
        <Field label="Spalte auf dem Strafenzettel" hint="Leer: steht hinter den anderen."><input id="mem-slip" inputMode="numeric" maxLength={3} value={f.slip || ""} onChange={(e) => set({ ...f, slip: Number(e.target.value.replace(/\D/g, "")) })} /></Field>
        <Field label="Dabei seit"><input id="mem-joined" type="date" value={f.joined} onChange={(e) => set({ ...f, joined: e.target.value })} /></Field>
      </Form>
      {old && !!old.active && <>
        <h3>Zugang</h3>
        {invite ? <>
          <p className="code">{invite}</p>
          <p className="hint">Der Code wird nur jetzt angezeigt. Er gilt auf allen Geräten von {old.name}.</p>
          <button type="button" className="wide" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setError("Kopieren ging nicht. Gib den Code von Hand weiter."))}>{copied ? "Kopiert" : "Einladung kopieren"}</button>
          {f.email && <a className="link" href={`mailto:${f.email}?subject=${encodeURIComponent("Dein Zugang zur Kegelclub-App")}&body=${encodeURIComponent(text)}`}>Per E-Mail schicken</a>}
        </> : <>
          <p className="hint">Ein neuer Code ersetzt den alten und meldet {old.name} auf anderen Geräten ab.</p>
          <button type="button" className="wide" onClick={newCode}>Neuen Zugangscode erstellen</button>
        </>}
        {!!old.claimed && old.role === "mitglied" && !canFine(s, old) && !canCash(s, old) && old.id !== me.id && <button type="button" className="link" onClick={async () => { if (await save("POST", `members/${key}/release`, {}, `Das Profil ${old.name} ist wieder frei`)) onClose(); }}>Abmelden und Profil wieder zur Auswahl freigeben</button>}
        {error && <p className="warn" role="alert">{error}</p>}
      </>}
    </Dialog>
  );
}

function PenaltySheet({ id, onClose }: { id?: string; onClose: () => void }) {
  const { s, save } = useClub();
  const [key] = useState(() => id ?? crypto.randomUUID());
  const old = s.penalties.find((p) => p.id === id);
  const [name, setName] = useState(old?.name ?? "");
  const [amount, setAmount] = useState(old ? plain(old.cents) : "");
  const [scope, setScope] = useState<Scope>(old?.scope ?? "einer");
  const [slip, setSlip] = useState(old?.slip ?? 0);
  const cents = parseEuro(amount);
  const send = async (active: number, msg: string) => { if (await save("PUT", `penalties/${key}`, { name, cents, active, scope, slip }, msg)) onClose(); };
  return (
    <Dialog title={old ? "Strafe bearbeiten" : "Neue Strafe"} onClose={onClose}>
      <Form onSubmit={() => send(1, "Strafe gespeichert")} label="Speichern" disabled={!name.trim() || !cents}
        extra={old && <button type="button" onClick={() => send(old.active ? 0 : 1, old.active ? "Strafe aus dem Katalog genommen" : "Strafe ist wieder im Katalog")} disabled={!name.trim() || !cents}>{old.active ? "Aus Katalog nehmen" : "Wieder aufnehmen"}</button>}>
        <Field label="Name"><input id="pen-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Betrag in Euro" hint="Schon eingetragene Strafen behalten ihren alten Betrag."><input id="pen-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,50" /></Field>
        <Field label="Zeile auf dem Strafenzettel" hint="Leer: steht nicht auf dem Zettel."><input id="pen-slip" inputMode="numeric" maxLength={3} value={slip || ""} onChange={(e) => setSlip(Number(e.target.value.replace(/\D/g, "")))} /></Field>
        <fieldset><legend>Wer zahlt?</legend><Choice label="Wer zahlt" value={scope} options={[["einer", "Wer es war"], ["andere", "Alle anderen"], ["alle", "Alle"]]} onChange={setScope} /></fieldset>
      </Form>
    </Dialog>
  );
}

function ClubSheet({ onClose }: { onClose: () => void }) {
  const { s, save } = useClub();
  const [name, setName] = useState(s.club.name);
  const [info, setInfo] = useState(s.club.info);
  const [amount, setAmount] = useState(plain(s.club.dues_cents));
  const cents = parseEuro(amount);
  return (
    <Dialog title="Club bearbeiten" onClose={onClose}>
      <Form onSubmit={async () => { if (await save("PUT", "club", { name, dues_cents: cents, info }, "Gespeichert")) onClose(); }} label="Speichern" disabled={!name.trim() || cents === null}>
        <Field label="Name des Clubs"><input id="club-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Üblicher Beitrag in Euro" hint="Wird beim Buchen von Beiträgen vorgeschlagen."><input id="club-dues" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Regeln" hint="Eine Regel je Zeile, zum Beispiel: Abmelden: bis Freitag vor dem Kegelabend"><textarea id="club-info" rows={8} maxLength={4000} value={info} onChange={(e) => setInfo(e.target.value)} /></Field>
      </Form>
    </Dialog>
  );
}

export function Sheets({ sheet, onClose }: { sheet: Sheet; onClose: () => void }) {
  switch (sheet.type) {
    case "fine": return <FineSheet eventId={sheet.eventId} onClose={onClose} />;
    case "booking": return <BookingSheet memberId={sheet.memberId} kind={sheet.kind} onClose={onClose} />;
    case "member": return <MemberSheet id={sheet.id} onClose={onClose} />;
    case "event": return <EventSheet id={sheet.id} onClose={onClose} />;
    case "editMember": return <EditMemberSheet id={sheet.id} onClose={onClose} />;
    case "penalty": return <PenaltySheet id={sheet.id} onClose={onClose} />;
    case "profile": return <ProfileSheet welcome={sheet.welcome} onClose={onClose} />;
    case "pay": return <PaySheet onClose={onClose} />;
    case "recap": return <RecapSheet eventId={sheet.eventId} onClose={onClose} />;
    case "invite": return <InviteSheet onClose={onClose} />;
    case "slip": return <SlipSheet eventId={sheet.eventId} onClose={onClose} />;
    case "settle": return <SettleSheet eventId={sheet.eventId} onClose={onClose} />;
    case "dev": return <DevSheet onClose={onClose} />;
    case "club": return <ClubSheet onClose={onClose} />;
  }
}
