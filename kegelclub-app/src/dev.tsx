import { useState } from "react";
import type { Role, Status } from "../shared/types.ts";
import { paypalName } from "../shared/logic.ts";
import { call } from "./api.ts";
import { Badge, Badges, Choice, Dialog, Field, Form, useClub } from "./ui.tsx";

/** Leitet aus dem Passwort den Schlüssel ab. Das Passwort selbst verlässt das Gerät nie. */
async function derive(password: string, salt: string) {
  const enc = new TextEncoder();
  const raw = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 600_000 }, raw, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const send = async (path: string, password: string) =>
  call("POST", path, { key: await derive(password, (await call("POST", "devsalt", {})).salt) });

function NewPassword({ label, onDone }: { label: string; onDone: () => Promise<unknown> }) {
  const [a, setA] = useState(""), [b, setB] = useState(""), [error, setError] = useState("");
  return (
    <Form label={label} disabled={a.length < 10 || a !== b} onSubmit={async () => {
      try { await send("devset", a); setA(""); setB(""); setError(""); await onDone(); } catch (e) { setError((e as Error).message); }
    }}>
      <Field label="Neues Passwort" hint="Mindestens 10 Zeichen. Nimm eines, das du sonst nirgends benutzt.">
        <input id="dev-new" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></Field>
      <Field label="Passwort wiederholen" hint={b && a !== b ? "Die Passwörter sind noch nicht gleich." : undefined}>
        <input id="dev-again" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></Field>
      {error && <p className="warn" role="alert">{error}</p>}
    </Form>
  );
}

function Unlock({ onDone }: { onDone: () => Promise<unknown> }) {
  const [pw, setPw] = useState(""), [error, setError] = useState("");
  return (
    <Form label="Entsperren" disabled={!pw} onSubmit={async () => {
      try { await send("devopen", pw); setPw(""); await onDone(); } catch (e) { setError((e as Error).message); }
    }}>
      <Field label="Passwort"><input id="dev-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      {error && <p className="warn" role="alert">{error}</p>}
    </Form>
  );
}

function StatusEditor({ status, onDone }: { status?: Status; onDone: () => void }) {
  const { s, save } = useClub();
  const [id] = useState(() => status?.id ?? crypto.randomUUID());
  const [name, setName] = useState(status?.name ?? "");
  const [color, setColor] = useState(status?.color ?? s.statuses.length % 8);
  const [fines, setFines] = useState(status?.fines ?? 0);
  const [cash, setCash] = useState(status?.cash ?? 0);
  const [meals, setMeals] = useState(status?.meals ?? 0);
  const used = s.members.filter((m) => m.status_ids.includes(id)).length;
  return (
    <Form label="Status speichern" disabled={!name.trim()} onSubmit={async () => { if (await save("PUT", `statuses/${id}`, { name, color, fines, cash, meals }, "Status gespeichert")) onDone(); }}
      extra={status ? <button type="button" onClick={async () => { if (await save("DELETE", `statuses/${id}`, {}, `Status „${status.name}“ gelöscht`)) onDone(); }}>{used ? `Löschen (${used} betroffen)` : "Löschen"}</button> : <button type="button" onClick={onDone}>Abbrechen</button>}>
      <Field label="Bezeichnung"><input id="st-name" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="Zum Beispiel Vorstand" /></Field>
      <div className="swatches" role="group" aria-label="Farbe">{[0, 1, 2, 3, 4, 5, 6, 7].map((c) => (
        <button type="button" key={c} aria-pressed={c === color} aria-label={`Farbe ${c + 1}`} onClick={() => setColor(c)}><Badge status={{ id: "", name: name || "Aa", color: c, fines: 0, cash: 0, meals: 0 }} /></button>
      ))}</div>
      <label className="switch"><input id="st-fines" type="checkbox" checked={!!fines} onChange={(e) => setFines(Number(e.target.checked))} /><span><b>Darf Strafen eintragen</b>Und auch wieder löschen. Ohne einen solchen Status kannst nur du das.</span></label>
      <label className="switch"><input id="st-cash" type="checkbox" checked={!!cash} onChange={(e) => setCash(Number(e.target.checked))} /><span><b>Führt die Kasse</b>Bestätigt gemeldete Zahlungen und bucht Zahlungen, Einnahmen und Ausgaben.</span></label>
      <label className="switch"><input id="st-meals" type="checkbox" checked={!!meals} onChange={(e) => setMeals(Number(e.target.checked))} /><span><b>Kopiert die Essensliste</b>Sehen können sie alle.</span></label>
    </Form>
  );
}

function Import() {
  const { save } = useClub();
  const [error, setError] = useState("");
  return (
    <>
      <p className="hint">Lädt Clubname, Beitrag, Status, Strafen, Mitglieder, Termine und Buchungen aus einer Datei. Bereits Vorhandenes bleibt unverändert.</p>
      <Field label="Clubdaten (JSON-Datei)"><input id="dev-file" type="file" accept=".json,application/json" onChange={async (e) => {
        const input = e.currentTarget;
        try { setError(""); await save("POST", "import", JSON.parse(await input.files![0]!.text()), "Clubdaten importiert"); }
        catch { setError("Diese Datei lässt sich nicht lesen."); }
        input.value = "";
      }} /></Field>
      {error && <p className="warn" role="alert">{error}</p>}
    </>
  );
}

const rights: [Role, string][] = [["mitglied", "Ansehen"], ["pflege", "Eintragen"], ["admin", "Admin"]];

export function DevSheet({ onClose }: { onClose: () => void }) {
  const { s, me, save, reload } = useClub();
  const [edit, setEdit] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [part, setPart] = useState<"spieler" | "status" | "system">("spieler");
  const power = (x: Status) => !!(x.fines || x.cash);
  const free = s.statuses.filter((x) => power(x) && !s.members.some((m) => m.active && m.status_ids.includes(x.id)));
  return (
    <Dialog title="Entwicklerbereich" onClose={onClose}>
      <Choice label="Abschnitt" value={part} options={[["spieler", "Spieler"], ["status", "Status"], ["system", "System"]]} onChange={setPart} />
      {part === "spieler" && <>
        <p className="hint">Tippe auf den Status, um ihn zu ändern. Jeder kann mehrere haben. Der Schriftführer trägt Strafen ein, der Kassenwart führt die Kasse. Die Funktion wechselt mit dem Status. Die Rechte daneben regeln den Rest, etwa Termine und Beiträge.</p>
        {!!free.length && <p className="warn">Noch nicht vergeben: {free.map((x) => x.name).join(", ")}. Bis dahin übernimmst du das.</p>}
        <ul className="players">{s.members.filter((m) => m.active).map((m) => (
          <li key={m.id}>
            <span className="names"><b>{m.name}</b>{m.real_name && <small>{m.real_name}</small>}</span>
            <button type="button" className="pick" aria-expanded={who === m.id} aria-label={`Status von ${m.name} ändern`} onClick={() => setWho(who === m.id ? null : m.id)}>
              {m.status_ids.length ? <Badges of={m} /> : "Status wählen"}</button>
            {m.id === me.id ? <span className="hint">Alle Rechte</span> :
              <select aria-label={`Rechte von ${m.name}`} value={m.role} onChange={(e) => save("PUT", `roles/${m.id}`, { role: e.target.value, status_ids: m.status_ids }, `${m.name}: Rechte geändert`)}>
                {rights.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>}
            {who === m.id && <div className="chips" role="group" aria-label={`Status für ${m.name}`}>{s.statuses.map((x) => {
              const on = m.status_ids.includes(x.id);
              return <button type="button" key={x.id} aria-pressed={on} disabled={power(x) && !m.claimed && !on && m.id !== me.id} onClick={() => save("PUT", `roles/${m.id}`, { role: m.role, status_ids: on ? m.status_ids.filter((y) => y !== x.id) : [...m.status_ids, x.id] })}>{x.name}</button>;
            })}{!m.claimed && m.id !== me.id && <p className="hint">Schriftführer oder Kassenwart kann {m.name} werden, sobald das Profil angemeldet ist.</p>}</div>}
          </li>
        ))}</ul>
      </>}
      {part === "status" && (edit !== null ? <StatusEditor key={edit} status={s.statuses.find((x) => x.id === edit)} onDone={() => setEdit(null)} /> : <>
        <ul className="rows">{s.statuses.map((x) => <li key={x.id}><div><Badge status={x} /><span>{s.members.filter((m) => m.status_ids.includes(x.id) && m.active).length} Spieler{!!x.fines && ", trägt Strafen ein"}{!!x.cash && ", führt die Kasse"}{!!x.meals && ", kopiert die Essensliste"}</span></div>
          <button type="button" className="quiet" aria-label={`${x.name} bearbeiten`} onClick={() => setEdit(x.id)}>Bearbeiten</button></li>)}</ul>
        <button type="button" className="wide" onClick={() => setEdit("")}>Neuer Status</button>
      </>)}
      {part === "system" && <>
        <h3>PayPal</h3>
        {s.dev === "offen" ? <PayPal key={s.club.paypal} /> : <>
          <p>{s.club.paypal ? <>Alle zahlen an <b>@{s.club.paypal}</b>.</> : "Es ist noch kein Empfänger hinterlegt."}</p>
          {ask ? <>
            <p className="hint">{s.dev === "neu" ? "Leg zuerst ein Passwort fest. Es schützt nur den PayPal-Empfänger, damit niemand die Zahlungen umleiten kann." : "Das Passwort gilt danach 30 Minuten."}</p>
            {s.dev === "neu" ? <NewPassword label="Passwort festlegen" onDone={reload} /> : <Unlock onDone={reload} />}
          </> : <button type="button" className="wide" onClick={() => setAsk(true)}>{s.club.paypal ? "Empfänger ändern" : "Empfänger eintragen"}</button>}</>}
        <h3>Clubdaten importieren</h3><Import />
        {s.dev === "offen" && <>
          <h3>Passwort ändern</h3><NewPassword label="Passwort ändern" onDone={reload} />
          <button type="button" className="wide" onClick={async () => { if (await save("POST", "devclose", {}, "PayPal ist gesperrt")) setAsk(false); }}>PayPal jetzt sperren</button></>}
      </>}
    </Dialog>
  );
}

function PayPal() {
  const { s, save } = useClub();
  const [link, setLink] = useState(s.club.paypal && `paypal.me/${s.club.paypal}`);
  const name = link.trim() ? paypalName(link) : "";
  return (
    <Form label="PayPal speichern" disabled={name === null || name === s.club.paypal} onSubmit={() => save("PUT", "paypal", { paypal: name ?? "" }, name ? "PayPal gespeichert" : "PayPal entfernt")}>
      <Field label="PayPal.Me-Link der Clubkasse" hint={name === null ? "Bitte so eingeben: paypal.me/EuerName" : "Dorthin zahlen alle. Nur du kannst ihn ändern, mit Passwort. Ohne Link kann niemand bezahlen."}>
        <input id="dev-paypal" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} value={link} onChange={(e) => setLink(e.target.value)} placeholder="paypal.me/EuerName" /></Field>
    </Form>
  );
}
