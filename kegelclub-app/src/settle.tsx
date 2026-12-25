import { useState } from "react";
import { euro, settle, type Absence } from "../shared/logic.ts";
import { Dialog, Form, dayShort, useClub } from "./ui.tsx";

/** Bucht am Ende eines Kegelabends Beiträge und den Durchschnitt für Fehlende. */
export function SettleSheet({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const { s, fines, save } = useClub();
  const event = s.events.find((e) => e.id === eventId)!;
  const active = s.members.filter((m) => m.active);
  const came = (id: string) => s.rsvps.some((r) => r.event_id === eventId && r.member_id === id && r.status === "ja");
  const present = active.filter((m) => came(m.id)), missing = active.filter((m) => !came(m.id));
  const [how, setHow] = useState<Record<string, string>>({});
  const [batch] = useState(() => crypto.randomUUID().slice(0, 18));
  const penalties = s.penalties.filter((p) => fines && p.active && /^(unentschuldigt|unnötiges abmelden|zu spät abmelden)/i.test(p.name));
  const absent = Object.fromEntries(missing.map((m) => [m.id, penalties.find((p) => p.id === how[m.id]) ?? how[m.id] ?? "entschuldigt"])) as Record<string, Absence>;
  const { average, entries } = settle({ entries: s.entries, present: present.map((m) => m.id), absent, dues: s.club.dues_cents, event, batch });
  const already = s.entries.some((e) => e.kind === "beitrag" && e.event_id === eventId);
  const total = entries.reduce((n, e) => n + e.cents, 0);
  const cost = (id: string) => entries.reduce((n, e) => (e.member_id === id ? n + e.cents : n), 0);
  return (
    <Dialog title={`Abend abrechnen, ${dayShort(event.starts_at)}`} onClose={onClose}>
      {already ? <p>Dieser Abend ist schon abgerechnet. Zum Korrigieren löschst du die Beiträge im Kassenbuch und rechnest neu ab.</p>
        : !present.length ? <p>Trag zuerst unter „Teilnahme“ ein, wer da war. Daraus ergibt sich der Durchschnitt.</p> : (
          <Form label={`${euro(total)} verbuchen`} disabled={!entries.length} onSubmit={async () => { if (await save("POST", "entries", { entries }, "Abend abgerechnet")) onClose(); }}>
            <div className="figures">
              <p className="figure"><strong>{present.length}</strong><span>Dabei</span></p>
              <p className="figure"><strong>{euro(average)}</strong><span>Erspielter Durchschnitt</span></p>
            </div>
            {!!missing.length && <fieldset><legend>Wer gefehlt hat</legend>
              <ul className="players">{missing.map((m) => <li key={m.id}><b>{m.name}</b>
                <select aria-label={`Fehlen von ${m.name}`} value={how[m.id] ?? "entschuldigt"} onChange={(e) => setHow({ ...how, [m.id]: e.target.value })}>
                  <option value="entschuldigt">Entschuldigt</option>{penalties.map((p) => <option key={p.id} value={p.id}>{p.name}, {euro(p.cents)}</option>)}<option value="befreit">Notfall, ohne Durchschnitt</option>
                </select><span className="num">{euro(cost(m.id))}</span></li>)}</ul></fieldset>}
            <p className="hint">Trag vorher alle Strafen ein. Wer fehlt, zahlt den Durchschnitt der Anwesenden. Der Monatsbeitrag von {euro(s.club.dues_cents)} wird nur gebucht, wenn er für diesen Monat noch fehlt.</p>
          </Form>
        )}
    </Dialog>
  );
}
