import { useMemo, useState } from "react";
import { balances, byPenalty, euro, parseEuro, penaltiesIn, today } from "../shared/logic.ts";
import type { Entry, EntryKind, EventKind, Role } from "../shared/types.ts";
import { call } from "./api.ts";
import { Bars, Choice, Dialog, Field, Form, MemberPicker, dayShort, monthName, useClub, type Sheet } from "./ui.tsx";

const plain = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

function FineSheet({ eventId, onClose }: { eventId?: string; onClose: () => void }) {
  const { s, save } = useClub();
  const now = today();
  // Vorauswahl: der jüngste Termin, der heute oder früher war.
  const past = s.events.filter((e) => !e.cancelled && e.starts_at.slice(0, 10) <= now).reverse().slice(0, 12);
  const [ev, setEv] = useState(eventId ?? past[0]?.id ?? "");
  const [who, setWho] = useState<string[]>([]);
  const [count, setCount] = useState<Record<string, number>>({});
  const [done, setDone] = useState("");
  // Die ID bleibt bei einem erneuten Versuch gleich, damit nichts doppelt gebucht wird.
  const [batch, setBatch] = useState(() => crypto.randomUUID().slice(0, 18));
  const list = s.penalties.filter((p) => p.active);
  const each = list.reduce((n, p) => n + (count[p.id] ?? 0) * p.cents, 0);
  const add = (id: string, d: number) => { setDone(""); setBatch(crypto.randomUUID().slice(0, 18)); setCount((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) })); };
  const pick = (ids: string[]) => { setDone(""); setBatch(crypto.randomUUID().slice(0, 18)); setWho(ids); };

  const submit = async () => {
    const date = s.events.find((e) => e.id === ev)?.starts_at.slice(0, 10) ?? now;
    const chosen = list.map((p, i) => ({ p, i, qty: count[p.id] ?? 0 })).filter((x) => x.qty);
    const entries = who.flatMap((m) => chosen.map(({ p, i, qty }) => ({
      id: `${batch}-${s.members.findIndex((x) => x.id === m)}-${i}`, kind: "strafe", member_id: m, event_id: ev || null, penalty_id: p.id, label: p.name, qty, cents: qty * p.cents, date,
    })));
    if (await save("POST", "entries", { entries })) {
      const names = who.map((m) => s.members.find((x) => x.id === m)!.name);
      setDone(`Eingetragen: ${names.length > 3 ? `${names.length} Personen` : names.join(", ")}, zusammen ${euro(each * who.length)}`);
      setWho([]); setCount({}); setBatch(crypto.randomUUID().slice(0, 18));
    }
  };
  return (
    <Dialog title="Strafen eintragen" onClose={onClose}>
      {!list.length ? <p>Der Strafenkatalog ist noch leer. Leg zuerst unter „Club“ eure Strafen an.</p> : (
        <Form onSubmit={submit} label={who.length && each ? `${euro(each * who.length)} eintragen` : "Eintragen"} disabled={!who.length || !each}>
          <Field label="Termin">
            <select id="fine-event" value={ev} onChange={(e) => setEv(e.target.value)}>
              {past.map((e) => <option key={e.id} value={e.id}>{e.title}, {dayShort(e.starts_at)}</option>)}
              <option value="">Ohne Termin, heute</option>
            </select>
          </Field>
          <MemberPicker picked={who} onChange={pick} />
          <fieldset>
            <legend>Wofür?</legend>
            <div className="fines">
              {list.map((p) => (
                <div key={p.id} className={count[p.id] ? "on" : ""}>
                  <button type="button" onClick={() => add(p.id, 1)} aria-label={`${p.name} hinzufügen`}><b>{p.name}</b><span>{euro(p.cents)}</span></button>
                  {!!count[p.id] && <button type="button" className="minus" onClick={() => add(p.id, -1)} aria-label={`${p.name} verringern`}>{count[p.id]}×<span aria-hidden="true">−</span></button>}
                </div>
              ))}
            </div>
          </fieldset>
          <p className="done" role="status">{done || (who.length > 1 && each ? `${who.length} Personen × ${euro(each)}` : "")}</p>
        </Form>
      )}
    </Dialog>
  );
}

const kinds: [EntryKind, string][] = [["zahlung", "Zahlung"], ["beitrag", "Beitrag"], ["strafe", "Sonderstrafe"], ["einnahme", "Einnahme"], ["ausgabe", "Ausgabe"]];
const help: Record<EntryKind, string> = {
  zahlung: "Ein Mitglied zahlt in die Kasse ein. Der offene Betrag sinkt.",
  beitrag: "Fälliger Beitrag. Er steht als offen, bis er bezahlt ist.",
  strafe: "Einmalige Strafe, die nicht im Katalog steht.",
  einnahme: "Geld ohne Bezug zu einem Mitglied, etwa der Startbestand oder eine Spende.",
  ausgabe: "Geld verlässt die Kasse, etwa für Bahnmiete oder Pokale.",
};

function BookingSheet({ memberId, kind: first = "zahlung", onClose }: { memberId?: string; kind?: EntryKind; onClose: () => void }) {
  const { s, save } = useClub();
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
  const twice = kind === "beitrag" ? who.filter((id) => s.entries.some((e) => e.kind === "beitrag" && e.member_id === id && e.date.slice(0, 7) === date.slice(0, 7))) : [];

  const change = (k: EntryKind) => { setKind(k); if (!touched) setAmount(preset(k, who[0])); };
  const pick = (ids: string[]) => { setWho(ids); if (!touched && kind === "zahlung") setAmount(ids.length === 1 ? preset(kind, ids[0]) : ""); };
  const submit = async () => {
    const base = { kind, label: label.trim() || fallback, qty: 1, cents, date, event_id: null, penalty_id: null };
    const entries = personal ? who.map((m) => ({ ...base, id: `${batch}-${s.members.findIndex((x) => x.id === m)}`, member_id: m })) : [{ ...base, id: batch, member_id: null }];
    if (await save("POST", "entries", { entries }, `${kinds.find((k) => k[0] === kind)![1]} über ${euro(cents! * entries.length)} gebucht`)) onClose();
  };
  return (
    <Dialog title="Buchung" onClose={onClose}>
      <Form onSubmit={submit} label="Buchen" disabled={!cents || !date || (personal && !who.length) || !(label.trim() || fallback)}>
        <Choice label="Art der Buchung" value={kind} options={kinds} onChange={change} />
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
  const { s, writer, open } = useClub();
  const m = s.members.find((x) => x.id === id)!;
  const own = s.entries.filter((e) => e.member_id === id);
  const saldo = balances(own).get(id) ?? 0;
  const year = today().slice(0, 4);
  const fines = byPenalty(penaltiesIn(own, year));
  return (
    <Dialog title={m.name} onClose={onClose}>
      <p className="figure"><strong className={saldo > 0 ? "due" : ""}>{euro(Math.abs(saldo))}</strong><span>{saldo > 0 ? "offen" : saldo < 0 ? "Guthaben" : "alles bezahlt"}</span></p>
      {writer && <button type="button" className="primary wide" onClick={() => open({ type: "booking", memberId: id })}>Zahlung buchen</button>}
      <h3>Strafen {year}</h3>
      {fines.length ? <Bars bars={fines} format={euro} detail={(b) => `${(b as (typeof fines)[number]).qty}×`} /> : <p className="hint">Noch keine Strafen in diesem Jahr.</p>}
      <h3>Letzte Buchungen</h3>
      <EntryList entries={own.slice(0, 8)} hideName />
    </Dialog>
  );
}

export function EntryList({ entries, hideName }: { entries: Entry[]; hideName?: boolean }) {
  const { s, writer, save } = useClub();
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
            {writer && <button type="button" className="quiet" aria-label={`${what} ${who ?? ""} löschen`} onClick={() => save("PUT", `entries/${e.id}`, { voided: true }, `${what} gelöscht`, ["PUT", `entries/${e.id}`, { voided: false }])}>Löschen</button>}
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
  const [f, set] = useState(() => old ?? { id: newId, title: "Kegelabend", kind: "kegeln" as EventKind, starts_at: `${today()}T${lastPlace?.starts_at.slice(11) ?? "19:30"}`, place: lastPlace?.place ?? "", note: "", cancelled: 0 });
  const send = async (cancelled: number, msg: string) => {
    const { id: key, ...body } = f;
    if (await save("PUT", `events/${key}`, { ...body, cancelled }, msg)) onClose();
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
  const [f, set] = useState(() => old ?? { id: key, name: "", role: "mitglied" as Role, active: 1, joined: today() });
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const store = (active: number, msg: string) => save("PUT", `members/${key}`, { name: f.name, role: f.role, joined: f.joined, active }, msg);
  const newCode = async () => {
    try { setInvite((await call("POST", `members/${key}/code`, {})).code); setCopied(false); setError(""); }
    catch (e) { setError((e as Error).message); }
  };
  const text = `Hallo ${f.name}, hier ist dein Zugang zur Kegelclub-App: ${location.origin}/#einladung-${invite}\nFalls du nach einem Code gefragt wirst: ${invite}`;
  return (
    <Dialog title={old ? old.name : "Neues Mitglied"} onClose={onClose}>
      <Form onSubmit={async () => { const isNew = !old; if (await store(f.active, "Mitglied gespeichert")) { if (isNew) await newCode(); else onClose(); } }} label="Speichern" disabled={!f.name.trim() || !f.joined}
        extra={old && old.id !== me.id && <button type="button" onClick={async () => { if (await store(old.active ? 0 : 1, old.active ? `${old.name} ist jetzt ehemalig` : `${old.name} ist wieder aktiv`)) onClose(); }}>{old.active ? "Austragen" : "Wieder aufnehmen"}</button>}>
        <Field label="Name"><input id="mem-name" maxLength={40} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
        <Field label="Rolle">
          <select id="mem-role" value={f.role} disabled={key === me.id} onChange={(e) => set({ ...f, role: e.target.value as Role })}>
            <option value="mitglied">Mitglied: sieht alles, sagt für sich zu oder ab</option>
            <option value="pflege">Kassenwart: trägt Strafen, Buchungen und Termine ein</option>
            <option value="admin">Admin: verwaltet zusätzlich Mitglieder und Zugänge</option>
          </select>
        </Field>
        <Field label="Dabei seit"><input id="mem-joined" type="date" value={f.joined} onChange={(e) => set({ ...f, joined: e.target.value })} /></Field>
      </Form>
      {old && !!old.active && <>
        <h3>Zugang</h3>
        {invite ? <>
          <p className="code">{invite}</p>
          <p className="hint">Der Code wird nur jetzt angezeigt. Er gilt auf allen Geräten von {old.name}.</p>
          <button type="button" className="wide" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setError("Kopieren ging nicht. Gib den Code von Hand weiter."))}>{copied ? "Kopiert" : "Einladung kopieren"}</button>
        </> : <>
          <p className="hint">Ein neuer Code ersetzt den alten und meldet {old.name} auf anderen Geräten ab.</p>
          <button type="button" className="wide" onClick={newCode}>Neuen Zugangscode erstellen</button>
        </>}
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
  const cents = parseEuro(amount);
  const send = async (active: number, msg: string) => { if (await save("PUT", `penalties/${key}`, { name, cents, active }, msg)) onClose(); };
  return (
    <Dialog title={old ? "Strafe bearbeiten" : "Neue Strafe"} onClose={onClose}>
      <Form onSubmit={() => send(1, "Strafe gespeichert")} label="Speichern" disabled={!name.trim() || !cents}
        extra={old && <button type="button" onClick={() => send(old.active ? 0 : 1, old.active ? "Strafe aus dem Katalog genommen" : "Strafe ist wieder im Katalog")} disabled={!name.trim() || !cents}>{old.active ? "Aus Katalog nehmen" : "Wieder aufnehmen"}</button>}>
        <Field label="Name"><input id="pen-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Betrag in Euro" hint="Schon eingetragene Strafen behalten ihren alten Betrag."><input id="pen-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,50" /></Field>
      </Form>
    </Dialog>
  );
}

function ClubSheet({ onClose }: { onClose: () => void }) {
  const { s, save } = useClub();
  const [name, setName] = useState(s.club.name);
  const [amount, setAmount] = useState(plain(s.club.dues_cents));
  const cents = parseEuro(amount);
  return (
    <Dialog title="Club bearbeiten" onClose={onClose}>
      <Form onSubmit={async () => { if (await save("PUT", "club", { name, dues_cents: cents }, "Gespeichert")) onClose(); }} label="Speichern" disabled={!name.trim() || cents === null}>
        <Field label="Name des Clubs"><input id="club-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Üblicher Beitrag in Euro" hint="Wird beim Buchen von Beiträgen vorgeschlagen."><input id="club-dues" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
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
    case "club": return <ClubSheet onClose={onClose} />;
  }
}
