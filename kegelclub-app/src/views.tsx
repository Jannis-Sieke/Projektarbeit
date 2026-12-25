import { useState } from "react";
import { attendance, balances, byMonth, byPenalty, cash, euro, pastEvenings, penaltiesIn, priciest, ranking, today, years } from "../shared/logic.ts";
import type { ClubEvent, Entry, EntryKind, RsvpStatus } from "../shared/types.ts";
import { call, isDemo } from "./api.ts";
import { EntryList } from "./sheets.tsx";
import { Bars, Choice, Months, Pins, dayLong, dayParts, dayShort, useClub } from "./ui.tsx";

const answers: [RsvpStatus, string][] = [["ja", "Dabei"], ["nein", "Absage"], ["offen", "Unsicher"]];

function Answer({ ev }: { ev: ClubEvent }) {
  const { s, me, save } = useClub();
  const mine = s.rsvps.find((r) => r.event_id === ev.id && r.member_id === me.id)?.status;
  return <Choice label="Deine Antwort" value={(mine ?? "") as RsvpStatus} options={answers} onChange={(status) => save("PUT", `rsvps/${ev.id}`, { member_id: me.id, status })} />;
}

const upcoming = (events: ClubEvent[]) => events.filter((e) => e.starts_at.slice(0, 10) >= today());

export function Home({ go }: { go: (tab: string) => void }) {
  const { s, me, writer, admin, open } = useClub();
  const saldo = balances(s.entries).get(me.id) ?? 0;
  const next = upcoming(s.events).find((e) => !e.cancelled);
  const year = today().slice(0, 4);
  const top = ranking(s.members, penaltiesIn(s.entries, year), "").filter((b) => b.value).slice(0, 3);
  const yes = next ? s.rsvps.filter((r) => r.event_id === next.id && r.status === "ja").length : 0;
  return (
    <>
      <section className="hero">
        <div>
          <h1>{s.club.name}</h1>
          <p className="figure"><strong>{euro(cash(s.entries))}</strong><span>in der Kasse</span></p>
          {writer && <button type="button" className="accent" onClick={() => open({ type: "fine" })}>Strafen eintragen</button>}
        </div>
        <Pins />
      </section>
      <div className="grid">
        {admin && (!s.penalties.length || s.members.length < 2 || !s.events.length) && (
          <section className="full">
            <h2>So richtet ihr euch ein</h2>
            <p className="hint">Den aktuellen Kassenstand trägst du als Einnahme mit der Bezeichnung „Startbestand“ ein.</p>
            <p className="actions">
              {!s.penalties.length && <button type="button" onClick={() => open({ type: "penalty" })}>Erste Strafe anlegen</button>}
              {s.members.length < 2 && <button type="button" onClick={() => open({ type: "editMember" })}>Mitglied einladen</button>}
              {!s.events.length && <button type="button" onClick={() => open({ type: "event" })}>Kegelabend planen</button>}
              {!s.entries.length && <button type="button" onClick={() => open({ type: "booking", kind: "einnahme" })}>Startbestand buchen</button>}
            </p>
          </section>
        )}
        <section>
          <h2>Dein Stand</h2>
          <p className="figure"><strong className={saldo > 0 ? "due" : ""}>{euro(Math.abs(saldo))}</strong><span>{saldo > 0 ? "noch offen" : saldo < 0 ? "Guthaben" : "alles bezahlt"}</span></p>
          <button type="button" onClick={() => open({ type: "member", id: me.id })}>Deine Strafen und Zahlungen</button>
        </section>
        <section>
          <h2>Nächster Termin</h2>
          {next ? <>
            <p className="lead"><b>{next.title}</b><br />{dayLong(next.starts_at)}, {next.starts_at.slice(11)} Uhr{next.place && <><br />{next.place}</>}</p>
            <Answer ev={next} />
            <button type="button" className="link" onClick={() => go("termine")}>{yes === 1 ? "1 Zusage" : `${yes} Zusagen`} ansehen</button>
          </> : <p className="hint">Es ist noch kein Termin geplant.</p>}
        </section>
        <section className="full">
          <h2>Die meisten Strafen {year}</h2>
          {top.length ? <Bars bars={top} format={euro} onPick={(id) => open({ type: "member", id })} /> : <p className="hint">In diesem Jahr gibt es noch keine Strafen.</p>}
          <button type="button" className="link" onClick={() => go("statistik")}>Zur ganzen Statistik</button>
        </section>
      </div>
    </>
  );
}

const plural: [EntryKind, string][] = [["strafe", "Strafen"], ["beitrag", "Beiträge"], ["zahlung", "Zahlungen"], ["einnahme", "Einnahmen"], ["ausgabe", "Ausgaben"]];
/** Fasst einen Tag zusammen: "Strafen 28,00 €, Beiträge 100,00 €". */
const summary = (entries: Entry[]) => plural.map(([kind, name]) => {
  const cents = entries.reduce((n, e) => (e.kind === kind ? n + e.cents : n), 0);
  return cents ? `${name} ${euro(cents)}` : "";
}).filter(Boolean).join(", ");

export function Money() {
  const { s, writer, open } = useClub();
  const [filter, setFilter] = useState<EntryKind | "">("");
  const [limit, setLimit] = useState(5);
  const [copied, setCopied] = useState("");
  const saldo = balances(s.entries);
  const bars = s.members.map((m) => ({ id: m.id, name: m.name, value: saldo.get(m.id) ?? 0 })).sort((a, b) => b.value - a.value);
  const due = bars.filter((b) => b.value > 0), credit = bars.filter((b) => b.value < 0);
  const total = due.reduce((n, b) => n + b.value, 0);
  const list = s.entries.filter((e) => !filter || e.kind === filter);
  const days = [...Map.groupBy(list, (e) => e.date)];
  const copy = () => navigator.clipboard.writeText(`Offene Beträge, Stand ${dayShort(today())}:\n${due.map((b) => `${b.name}: ${euro(b.value)}`).join("\n")}`)
    .then(() => setCopied("Liste kopiert"), () => setCopied("Kopieren ging nicht"));
  return (
    <>
      <section className="hero flat">
        <h1>Kasse</h1>
        <div className="figures">
          <p className="figure"><strong>{euro(cash(s.entries))}</strong><span>vorhanden</span></p>
          <p className="figure"><strong>{euro(total)}</strong><span>noch offen</span></p>
        </div>
        {writer && <p className="actions">
          <button type="button" className="accent" onClick={() => open({ type: "booking" })}>Buchung</button>
          <button type="button" onClick={() => open({ type: "booking", kind: "beitrag" })}>Beiträge für alle</button>
        </p>}
      </section>
      <div className="grid">
        <section>
          <h2>Wer noch zahlen muss</h2>
          {due.length ? <>
            <Bars bars={due} format={euro} onPick={(id) => open(writer ? { type: "booking", memberId: id } : { type: "member", id })} />
            <button type="button" className="link" onClick={copy}>{copied || "Als Liste für den Gruppenchat kopieren"}</button>
          </> : <p className="hint">Alle haben bezahlt.</p>}
          {!!credit.length && <p className="hint">Guthaben: {credit.map((b) => `${b.name} ${euro(-b.value)}`).join(", ")}</p>}
        </section>
        <section>
          <h2>Kassenbuch</h2>
          <Choice label="Buchungen filtern" value={filter} onChange={(v) => { setFilter(v); setLimit(5); }}
            options={[["", "Alles"], ["strafe", "Strafen"], ["beitrag", "Beiträge"], ["zahlung", "Zahlungen"], ["ausgabe", "Ausgaben"], ["einnahme", "Einnahmen"]]} />
          {!days.length && <p className="hint">Noch keine Buchungen.</p>}
          <div className="days">{days.slice(0, limit).map(([date, entries]) => (
            <details key={date}>
              <summary><span><b>{dayShort(date)}</b><small>{summary(entries)}</small></span></summary>
              <EntryList entries={entries} />
            </details>
          ))}</div>
          {days.length > limit && <button type="button" onClick={() => setLimit(limit + 10)}>Mehr Tage anzeigen</button>}
        </section>
      </div>
    </>
  );
}

function EventRow({ ev, past }: { ev: ClubEvent; past?: boolean }) {
  const { s, writer, open, save } = useClub();
  const [edit, setEdit] = useState(false);
  const status = (id: string) => s.rsvps.find((r) => r.event_id === ev.id && r.member_id === id)?.status;
  const active = s.members.filter((m) => m.active || status(m.id) === "ja");
  const names = (st: RsvpStatus | undefined) => active.filter((m) => status(m.id) === st).map((m) => m.name);
  const yes = names("ja"), no = names("nein"), unsure = names("offen"), silent = names(undefined);
  const { day, month } = dayParts(ev.starts_at);
  return (
    <li className={ev.cancelled ? "event off" : "event"}>
      <div className="date"><b>{day}</b>{month}</div>
      <div>
        <h3>{ev.title}</h3>
        <p>{ev.cancelled ? "Abgesagt" : <>{dayLong(ev.starts_at)}, {ev.starts_at.slice(11)} Uhr{ev.place && `, ${ev.place}`}</>}</p>
        {!ev.cancelled && <>
          {ev.note && <p className="hint">{ev.note}</p>}
          {!past && <Answer ev={ev} />}
          <p className="people">{!!yes.length && <span><b>{yes.length} {past ? "dabei" : "zugesagt"}:</b> {yes.join(", ")}</span>}
            {!!no.length && <span><b>{no.length} {past ? "gefehlt" : "abgesagt"}:</b> {no.join(", ")}</span>}
            {!!unsure.length && <span><b>{unsure.length} unsicher:</b> {unsure.join(", ")}</span>}
            {silent.length === active.length ? <span>Noch keine Antworten</span> : !!silent.length && <span><b>{silent.length} ohne Antwort:</b> {silent.join(", ")}</span>}</p>
        </>}
        {writer && <p className="actions">
          <button type="button" onClick={() => open({ type: "event", id: ev.id })}>Bearbeiten</button>
          {!ev.cancelled && <button type="button" aria-expanded={edit} onClick={() => setEdit(!edit)}>{edit ? "Fertig" : "Teilnahme"}</button>}
          {past && !ev.cancelled && <button type="button" onClick={() => open({ type: "fine", eventId: ev.id })}>Strafen</button>}
        </p>}
        {edit && <><p className="hint">Tippen wechselt zwischen dabei und nicht dabei.</p>
          <div className="chips">{active.map((m) => <button type="button" key={m.id} aria-pressed={status(m.id) === "ja"} onClick={() => save("PUT", `rsvps/${ev.id}`, { member_id: m.id, status: status(m.id) === "ja" ? "nein" : "ja" })}>{m.name}</button>)}</div></>}
      </div>
    </li>
  );
}

export function Events() {
  const { s, writer, open } = useClub();
  const [limit, setLimit] = useState(4);
  const next = upcoming(s.events);
  const past = s.events.filter((e) => !next.includes(e)).reverse();
  return (
    <>
      <section className="hero flat"><h1>Termine</h1>{writer && <p className="actions"><button type="button" className="accent" onClick={() => open({ type: "event" })}>Neuer Termin</button></p>}</section>
      <div className="grid">
        <section><h2>Demnächst</h2>{next.length ? <ul className="events">{next.map((e) => <EventRow key={e.id} ev={e} past={false} />)}</ul> : <p className="hint">Es ist noch kein Termin geplant.</p>}</section>
        <section><h2>Vergangen</h2>{past.length ? <ul className="events">{past.slice(0, limit).map((e) => <EventRow key={e.id} ev={e} past />)}</ul> : <p className="hint">Hier erscheinen vergangene Termine.</p>}
          {past.length > limit && <button type="button" onClick={() => setLimit(limit + 8)}>Mehr anzeigen</button>}</section>
      </div>
    </>
  );
}

export function Stats() {
  const { s, open } = useClub();
  const all = years(s);
  const [year, setYear] = useState(all[0]!);
  const [pen, setPen] = useState("");
  const fines = penaltiesIn(s.entries, year);
  const total = fines.reduce((n, e) => n + e.cents, 0);
  const kinds = byPenalty(fines);
  const evenings = pastEvenings(s.events, year);
  const att = attendance(s.members, evenings, s.rsvps);
  const rank = ranking(s.members, fines, pen);
  const known = kinds.filter((k) => k.id !== "frei");
  const shown = pen && !known.some((k) => k.id === pen) ? "" : pen;
  const months = byMonth(fines, year);
  const dear = priciest(s.events, fines);
  const leaders = (list: { name: string; value: number }[]) => { const best = list[0]?.value; return list.filter((b) => b.value === best).map((b) => b.name); };
  const join = (n: string[]) => (n.length > 2 ? `${n[0]} und ${n.length - 1} weitere` : n.join(" und "));
  const often = [...known].sort((a, b) => b.qty - a.qty)[0];
  const king = often ? ranking(s.members, fines, often.id) : [];
  const tidy = ranking(s.members, fines, "").filter((b) => att.some((a) => a.id === b.id && a.was > 0))
    .map((b) => ({ ...b, value: b.value / att.find((a) => a.id === b.id)!.was })).sort((a, b) => a.value - b.value);
  return (
    <>
      <section className="hero flat">
        <h1>Statistik</h1>
        <div className="figures">
          <p className="figure"><strong>{euro(total)}</strong><span>Strafen {year || "insgesamt"}</span></p>
          {!!evenings.length && <p className="figure"><strong>{euro(Math.round(total / evenings.length))}</strong><span>je Kegelabend</span></p>}
        </div>
        <Choice label="Zeitraum" value={year} options={[...all.map((y): [string, string] => [y, y]), ["", "Gesamt"]]} onChange={setYear} />
      </section>
      {!fines.length ? <div className="grid"><section className="full"><p className="hint">In diesem Zeitraum gibt es noch keine Strafen. Sobald ihr welche eintragt, erscheinen hier Ranglisten und Verläufe.</p></section></div> : (
        <div className="grid">
          <section className="full titles">
            {often && <div><h3>Spitzenreiter {often.name}</h3><p><b>{join(leaders(king))}</b>{king[0]!.value}× {often.name}</p></div>}
            {!!tidy.length && <div><h3>Bravste Runde</h3><p><b>{join(leaders(tidy))}</b>{euro(Math.round(tidy[0]!.value))} je Abend</p></div>}
            {!!att.length && <div><h3>Dauerbrenner</h3><p><b>{join(leaders(att))}</b>{att[0]!.value} % der Abende dabei</p></div>}
            {dear && <div><h3>Teuerster Abend</h3><p><b>{dayShort(dear.event.starts_at)}</b>{euro(dear.cents)} Strafen</p></div>}
          </section>
          <section>
            <h2>Rangliste</h2>
            <label className="field"><span className="sr">Rangliste nach</span>
              <select id="rank-by" value={shown} onChange={(e) => setPen(e.target.value)}><option value="">Alle Strafen in Euro</option>{known.map((k) => <option key={k.id} value={k.id}>{k.name}, Anzahl</option>)}</select></label>
            <Bars bars={shown === pen ? rank : ranking(s.members, fines, "")} format={shown ? (n) => `${n}×` : euro} onPick={(id) => open({ type: "member", id })} />
          </section>
          <section>
            {year && <><h2>Strafen je Monat</h2><Months values={months} format={euro} /></>}
            <h2>Wofür gezahlt wird</h2>
            <Bars bars={kinds} format={euro} detail={(b) => `${(b as (typeof kinds)[number]).qty}×`} />
          </section>
          {!!att.length && <section className="full"><h2>Teilnahme an Kegelabenden</h2>
            <Bars bars={att} format={(n) => `${n} %`} detail={(b) => { const a = b as (typeof att)[number]; return `${a.was} von ${a.of}`; }} onPick={(id) => open({ type: "member", id })} /></section>}
        </div>
      )}
    </>
  );
}

const roleName = { admin: "Admin", pflege: "Kassenwart", mitglied: "Mitglied" };

export function ClubView({ reload }: { reload: () => void }) {
  const { s, writer, admin, open } = useClub();
  const [old, setOld] = useState(false);
  const members = s.members.filter((m) => m.active || old), penalties = s.penalties.filter((p) => p.active || old);
  const hasOld = [...s.members, ...s.penalties].some((x) => !x.active);
  return (
    <>
      <section className="hero flat"><h1>{s.club.name}</h1>{admin && <p className="actions"><button type="button" onClick={() => open({ type: "club" })}>Club bearbeiten</button></p>}</section>
      <div className="grid">
        <section>
          <h2>Mitglieder</h2>
          <ul className="rows">{members.map((m) => <li key={m.id} className={m.active ? "" : "off"}>
            <button type="button" onClick={() => open({ type: "member", id: m.id })}><b>{m.name}</b><span>{m.active ? roleName[m.role] : "Ehemalig"}</span></button>
            {admin && <button type="button" className="quiet" aria-label={`${m.name} verwalten`} onClick={() => open({ type: "editMember", id: m.id })}>Verwalten</button>}
          </li>)}</ul>
          {admin && <button type="button" onClick={() => open({ type: "editMember" })}>Mitglied hinzufügen</button>}
        </section>
        <section>
          <h2>Strafenkatalog</h2>
          {!penalties.length && <p className="hint">Noch keine Strafen angelegt.</p>}
          <ul className="rows">{penalties.map((p) => <li key={p.id} className={p.active ? "" : "off"}>
            <div><b>{p.name}</b><span>{euro(p.cents)}</span></div>
            {writer && <button type="button" className="quiet" aria-label={`${p.name} bearbeiten`} onClick={() => open({ type: "penalty", id: p.id })}>Bearbeiten</button>}
          </li>)}</ul>
          {writer && <button type="button" onClick={() => open({ type: "penalty" })}>Strafe hinzufügen</button>}
        </section>
        <section className="full actions">
          {hasOld && <button type="button" onClick={() => setOld(!old)}>{old ? "Ehemalige ausblenden" : "Ehemalige und alte Strafen zeigen"}</button>}
          {!isDemo && <button type="button" onClick={async () => { await call("POST", "logout", {}).catch(() => {}); reload(); }}>Abmelden</button>}
        </section>
      </div>
    </>
  );
}
