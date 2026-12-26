import { useState, type ReactNode } from "react";
import { birthdays, canCash, canFine, mealList, needsSettle, tracked, attendance, balances, byMonth, byPenalty, cash, cashHistory, euro, pastEvenings, penaltiesIn, priciest, ranking, specials, today, years } from "../shared/logic.ts";
import { clubSheets } from "../shared/export.ts";
import { workbook } from "../shared/xlsx.ts";
import type { ClubEvent, Entry, EntryKind, RsvpStatus } from "../shared/types.ts";
import { call, isDemo } from "./api.ts";
import { Avatar, Count, Faces, MiniColumns, MiniLine, Bubbles, LiveLogo, PinRow, Podium } from "./live.tsx";
import { Compare, RecapCard } from "./recap.tsx";
import { Checks, EveningAll, MyEvening, MyPayment, Paid } from "./pay.tsx";
import { MealCard, MealPage, cutlery, useMealEvent } from "./meals.tsx";
import { EntryList } from "./sheets.tsx";
import { Columns, Heat, Line } from "./charts.tsx";
import { Badges, Bars, Choice, EditButton, Icon, Top, dayLong, dayMonth, dayParts, dayShort, useClub } from "./ui.tsx";

const icons = {
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01", wallet: "M4 7h16v12H4ZM4 7l11-3v3M16 13h.01", line: "M4 4v16h16M7 15l4-5 3 3 5-7",
  book: "M12 6c-2-1.500-5-2-8-1.500v14c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500v-14c-3-.5-6 0-8 1.500ZM12 6v14", next: "M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4M10 13l3 2-3 2",
  invite: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-4 2-6 6-6s6 2 6 6M18 8v6M15 11h6", face: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-5 3-7 8-7s8 2 8 7",
  cake: "M4 20h16M5 20v-8h14v8M5 15c2 2 3 2 4.700 0 2 2 3 2 4.700 0 2 2 3 2 4.600 0M12 12V8M12 5h.01",
  past: "M4 12a8 8 0 1 0 2.500-5.800M4 4v4h4M12 8v4l3 2", cup: "M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4M12 14v3M8 20h8M9 20c0-2 1-3 3-3s3 1 3 3",
  rank: "M4 20v-7h5v7M9 20V5h6v15M15 20v-9h5v9M3 20h18", columns: "M5 20v-7M12 20V4M19 20v-11", coins: "M12 4c4 0 7 1.300 7 3s-3 3-7 3-7-1.300-7-3 3-3 7-3ZM5 7v5c0 1.700 3 3 7 3s7-1.300 7-3V7M5 12v5c0 1.700 3 3 7 3s7-1.300 7-3v-5",
  grid: "M4 4h16v16H4ZM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16", star: "M12 4l2.500 5 5.500.8-4 3.900 1 5.500-5-2.600-5 2.600 1-5.500-4-3.900 5.500-.8Z",
  check: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-4 2-6 6-6 1.500 0 2.800.3 3.800.9M14 18l2 2 5-5", people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-4 2-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .7 3 2.700 3 6",
  rules: "M6 3h9l4 4v14H6ZM15 3v4h4M9 12h7M9 16h7", download: "M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14", edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3", meal: cutlery, lock: "M6 11h12v9H6ZM8 11V8a4 4 0 0 1 8 0v3",
};

/** Kachel: öffnet eine Unterseite (href) oder einen Dialog (onOpen). */
interface Tile { name: string; icon: keyof typeof icons; note?: string; /** Kleines Bild oben rechts. */ art?: ReactNode; href?: string; onOpen?: () => void }
function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="tiles">{tiles.map(({ name, icon, note, art, href, onOpen }) => {
      const inner = <><Icon d={icons[icon]} />{art && <span className="art">{art}</span>}<b>{name}</b>{note && <small>{note}</small>}</>;
      return href ? <a key={name} href={`#${href}`}>{inner}</a> : <button type="button" key={name} onClick={onOpen}>{inner}</button>;
    })}</div>
  );
}

/** Bereich mit Übersicht (children und Kacheln) und je einer Unterseite pro Kachel, Adresse "#bereich/teil". */
interface Part { id: string; name: string; icon: keyof typeof icons; note?: string; art?: ReactNode; body: ReactNode }
function Page({ tab, title, sub, parts, extra = [], tools, children }: {
  tab: string; title: string; sub: string; parts: Part[]; extra?: Tile[]; /** Auf Unterseiten rechts neben dem Titel. */ tools?: ReactNode; children?: ReactNode;
}) {
  const part = parts.find((p) => p.id === sub);
  if (part) return (
    <>
      <a className="back" href={`#${tab}`}><Icon d="M15 5l-7 7 7 7" />{title}</a>
      <Top title={part.name}>{tools}</Top>
      <div className="grid"><section>{part.body}</section></div>
    </>
  );
  return <>{children}<Tiles tiles={[...parts.map((p) => ({ ...p, href: `${tab}/${p.id}` })), ...extra]} /></>;
}

const answers: [RsvpStatus, string][] = [["ja", "Dabei"], ["nein", "Raus"]];

function Answer({ ev }: { ev: ClubEvent }) {
  const { s, me, save } = useClub();
  const mine = s.rsvps.find((r) => r.event_id === ev.id && r.member_id === me.id)?.status;
  return <Choice label="Deine Antwort" value={(mine ?? "") as RsvpStatus} options={answers} onChange={(status) => save("PUT", `rsvps/${ev.id}`, { member_id: me.id, status })} />;
}

const part = () => { const h = new Date().getHours(); return h < 5 || h >= 18 ? "Guten Abend" : h < 11 ? "Guten Morgen" : "Guten Tag"; };
const daysTo = (date: string) => Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today())) / 864e5);
const inDays = (date: string) => { const n = daysTo(date); return n === 0 ? "Heute" : n === 1 ? "Morgen" : `In ${n} Tagen`; };

const upcoming = (events: ClubEvent[]) => events.filter((e) => e.starts_at.slice(0, 10) >= today());

export function Home({ sub }: { sub: string }) {
  const { s, me, fines, cash: mayCash, admin, open } = useClub();
  const waiting = mayCash ? s.payments.filter((p) => p.state === "offen").length : 0;
  const saldo = balances(s.entries).get(me.id) ?? 0;
  const next = upcoming(s.events).find((e) => !e.cancelled);
  const year = today().slice(0, 4);
  const top = ranking(s.members, penaltiesIn(s.entries, year), "").filter((b) => b.value).slice(0, 5);
  const yes = next ? s.rsvps.filter((r) => r.event_id === next.id && r.status === "ja").length : 0;
  const order = ["ja", undefined, "nein"];
  const people = !next ? [] : s.members.map((m) => ({ m, st: s.rsvps.find((r) => r.event_id === next.id && r.member_id === m.id)?.status }))
    .filter(({ m, st }) => m.active || st === "ja").sort((a, b) => Number(b.m.id === me.id) - Number(a.m.id === me.id) || order.indexOf(a.st) - order.indexOf(b.st))
    .map(({ m, st }) => ({ id: m.id, up: st === "ja", out: st === "nein", me: m.id === me.id, text: m.id === me.id ? `Du ${st === "ja" ? "bist dabei" : st === "nein" ? "bist raus" : "hast noch nicht geantwortet"}` : `${m.name} ${st === "ja" ? "ist dabei" : st === "nein" ? "ist raus" : "hat noch nicht geantwortet"}` }));
  const last = pastEvenings(s.events, "").at(-1);
  const party = birthdays(s.members, today()).filter((b) => daysTo(b.date) <= 14);
  const parts: Part[] = [
    { id: "abend", name: "Strafen vom Abend", icon: "columns", note: "Gesamt je Spieler", body: <EveningAll /> },
    { id: "strafen", name: "Meiste Strafen", icon: "cup", note: `Top 5 in ${year}`, body: <>
      {top.length ? <Ranking bars={top} format={euro} /> : <p className="hint">In diesem Jahr gibt es noch keine Strafen.</p>}
      <a className="link" href="#statistik/rangliste">Zur ganzen Rangliste</a></> },
    { id: "buchungen", name: "Deine Buchungen", icon: "list", note: "Strafen und Zahlungen", body: <>
      <EntryList hideName readOnly entries={s.entries.filter((e) => e.member_id === me.id).slice(0, 10)} />
      <button type="button" className="link" onClick={() => open({ type: "member", id: me.id })}>Dein ganzes Konto</button></> },
  ];
  return (
    <Page tab="start" title="Start" sub={sub} parts={parts} extra={[
      ...(fines && last ? [{ name: "Strafenzettel", icon: "grid" as const, note: `Vom ${dayShort(last.starts_at)} übertragen`, onOpen: () => open({ type: "slip", eventId: last.id }) }] : []),
      { name: "Strafenkatalog", icon: "coins", note: "Was kostet was?", href: "club/strafen" },
      { name: "Teilnahme", icon: "check", note: "Wer ist oft dabei?", href: "statistik/teilnahme" },
    ]}>
      <header className="top home">
        <LiveLogo />
        <div><h1>{s.club.name}</h1><p className="ident"><span>{part()}, {me.name}</span><Badges of={me} /></p></div>
        {fines && <button type="button" className="primary" onClick={() => open({ type: "fine" })}>Strafen eintragen</button>}
      </header>
      <section className="stats">
        <p className="figure"><strong><Count id="kasse" value={cash(s.entries)} format={euro} /></strong><span>In der Kasse</span></p>
        <p className="figure"><strong className={saldo > 0 ? "due" : ""}><Count id="saldo" value={Math.abs(saldo)} format={euro} /></strong><span>{saldo < 0 ? "Dein Guthaben" : "Du zahlst noch"}</span></p>
        <p className="figure"><strong><Count id={`strafen${year}`} value={penaltiesIn(s.entries, year).reduce((n, e) => n + e.cents, 0)} format={euro} /></strong><span>Strafen {year}</span></p>
      </section>
      <div className="grid">
        {admin && (!s.penalties.length || s.members.length < 2 || !s.events.length) && (
          <section>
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
        {waiting > 0 && <section className="todo"><h2>{waiting === 1 ? "Eine Zahlung wartet" : `${waiting} Zahlungen warten`} auf deine Prüfung</h2><a className="link" href="#kasse/pruefen">Jetzt prüfen</a></section>}
        <Paid />
        <RecapCard />
        <section className={next ? "hero" : ""}>
          {next && <Bubbles n={11} />}
          <h2>{next ? next.title : "Nächster Termin"}</h2>
          {next ? <>
            <p className="when"><strong>{inDays(next.starts_at)}</strong><span>{dayLong(next.starts_at)}, {next.starts_at.slice(11)} Uhr{next.place && `, ${next.place}`}</span></p>
            <PinRow people={people} />
            <Answer ev={next} />
            <a className="link" href="#termine/kommende">{yes === 1 ? "1 Zusage" : `${yes} Zusagen`} ansehen</a>
          </> : <p className="hint">Es ist noch kein Termin geplant.</p>}
        </section>
        <MealCard />
        <MyEvening />
        <MyPayment />
        {!!party.length && <section className="party">{party.map(({ member, date, age }) => (
          <a key={member.id} href="#termine/geburtstage"><Avatar id={member.id} big /><span><b>{member.name} wird {age}</b><small>{inDays(date)}{daysTo(date) > 0 && `, am ${dayMonth(date)}`}</small></span><Icon d={icons.cake} /></a>))}</section>}
      </div>
    </Page>
  );
}

/** Treppchen für die ersten drei, danach Balken im selben Maßstab. */
function Ranking({ bars, format }: { bars: { id: string; name: string; value: number }[]; format: (n: number) => string }) {
  const { open } = useClub();
  const pick = (id: string) => open({ type: "member", id });
  if (bars.length < 3 || !bars[2]!.value) return <Bars bars={bars} format={format} onPick={pick} />;
  return <><Podium bars={bars} format={format} onPick={pick} />{bars.length > 3 && <Bars bars={bars.slice(3)} max={bars[0]!.value} format={format} onPick={pick} />}</>;
}

const plural: [EntryKind, string][] = [["strafe", "Strafen"], ["beitrag", "Beiträge"], ["zahlung", "Zahlungen"], ["einnahme", "Einnahmen"], ["ausgabe", "Ausgaben"]];
/** Fasst einen Tag zusammen: "Strafen 28,00 €, Beiträge 100,00 €". */
const summary = (entries: Entry[]) => plural.map(([kind, name]) => {
  const cents = entries.reduce((n, e) => (e.kind === kind ? n + e.cents : n), 0);
  return cents ? `${name} ${euro(cents)}` : "";
}).filter(Boolean).join(", ");

export function Money({ sub }: { sub: string }) {
  const { s, me, writer, cash: mayCash, open } = useClub();
  const [filter, setFilter] = useState<EntryKind | "">("");
  const [limit, setLimit] = useState(5);
  const [copied, setCopied] = useState("");
  const [note, setNote] = useState("");
  const excel = async () => {
    const file = new File([workbook(clubSheets(s))], `Kasse-${today()}.xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    try {
      // Am Handy das Teilen-Menü: Eine App vom Home-Bildschirm kann Dateien oft nicht direkt laden.
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    } catch (e) { if ((e as Error).name === "AbortError") return; }
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setNote("Datei erstellt");
  };
  const saldo = balances(s.entries);
  const bars = s.members.map((m) => ({ id: m.id, name: m.name, value: saldo.get(m.id) ?? 0 })).sort((a, b) => b.value - a.value);
  const due = bars.filter((b) => b.value > 0), credit = bars.filter((b) => b.value < 0);
  const total = due.reduce((n, b) => n + b.value, 0);
  const owed = s.entries.reduce((n, e) => (e.kind === "strafe" || e.kind === "beitrag" ? n + e.cents : n), 0);
  const share = owed ? Math.max(0, 1 - total / owed) : 1;
  const list = s.entries.filter((e) => !filter || e.kind === filter);
  const days = [...Map.groupBy(list, (e) => e.date)];
  const copy = () => navigator.clipboard.writeText(`Offene Beträge, Stand ${dayShort(today())}:\n${due.map((b) => `${b.name}: ${euro(b.value)}`).join("\n")}`)
    .then(() => setCopied("Liste kopiert"), () => setCopied("Kopieren ging nicht"));
  const waiting = s.payments.filter((p) => p.state === "offen").length;
  const parts: Part[] = [
    ...(mayCash ? [{ id: "pruefen", name: "Zahlungen prüfen", icon: "check" as const, note: waiting ? `${waiting} ${waiting === 1 ? "wartet" : "warten"} auf dich` : "Alles geprüft", body: <Checks /> }] : []),
    { id: "offen", name: "Wer noch zahlen muss", icon: "wallet", note: due.length ? `${due.length} offen` : "Alle haben bezahlt", body: <>
          {due.length ? <>
            <Bars bars={due} format={euro} onPick={(id) => open(mayCash ? { type: "booking", memberId: id } : { type: "member", id })} />
            <button type="button" className="link" onClick={copy}>{copied || "Als Liste für den Gruppenchat kopieren"}</button>
          </> : <p className="hint">Alle haben bezahlt.</p>}
          {!!credit.length && <p className="hint">Guthaben: {credit.map((b) => `${b.name} ${euro(-b.value)}`).join(", ")}</p>}</> },
    { id: "buch", name: "Kassenbuch", icon: "book", note: "Alle Buchungen", body: <>
          <select id="book-filter" aria-label="Buchungen filtern" value={filter} onChange={(e) => { setFilter(e.target.value as EntryKind | ""); setLimit(5); }}>
            <option value="">Alle Buchungen</option>{plural.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
          </select>
          {!days.length && <p className="hint">Noch keine Buchungen.</p>}
          <div className="days">{days.slice(0, limit).map(([date, entries]) => (
            <details key={date}>
              <summary><span><b>{dayShort(date)}</b><small>{summary(entries)}</small></span></summary>
              <EntryList entries={entries} />
            </details>
          ))}</div>
          {days.length > limit && <button type="button" onClick={() => setLimit(limit + 10)}>Mehr Tage anzeigen</button>}</> },
    { id: "verlauf", name: "Kassenverlauf", icon: "line", note: "Entwicklung als Grafik", art: <MiniLine values={cashHistory(s.entries).map((p) => p.value)} />, body: <Line points={cashHistory(s.entries)} format={euro} /> },
  ];
  return (
    <Page tab="kasse" title="Kasse" sub={sub} parts={parts} extra={[{ name: "Dein Konto", icon: "list", note: "Strafen und Zahlungen", onOpen: () => open({ type: "member", id: me.id }) },
      ...(mayCash ? [{ name: "Als Excel herunterladen", icon: "download" as const, note: note || "Kasse und offene Beträge", onOpen: () => void excel() }] : [])]}>
      <Top title="Kasse">{(writer || mayCash) && <p className="actions">
        {writer && <button type="button" onClick={() => open({ type: "booking", kind: "beitrag" })}>Beiträge</button>}
        <button type="button" className="primary" onClick={() => open({ type: "booking" })}>Neue Buchung</button>
      </p>}</Top>
      <section className="stats">
        <p className="figure"><strong><Count id="kasse" value={cash(s.entries)} format={euro} /></strong><span>In der Kasse</span></p>
        <p className="figure"><strong><Count id="offen" value={total} format={euro} /></strong><span>Noch offen</span></p>
        <p className="figure"><strong>{Math.round(share * 100)} %</strong><span>Bezahlt</span><i className="track"><i style={{ width: `${share * 100}%` }} /></i></p>
      </section>
      <div className="grid"><MyPayment /></div>
    </Page>
  );
}

function EventRow({ ev, past }: { ev: ClubEvent; past?: boolean }) {
  const { s, writer, fines, open, save } = useClub();
  const [edit, setEdit] = useState(false);
  const status = (id: string) => s.rsvps.find((r) => r.event_id === ev.id && r.member_id === id)?.status;
  const active = s.members.filter((m) => m.active || status(m.id) === "ja");
  const names = (st: RsvpStatus | undefined) => active.filter((m) => status(m.id) === st).map((m) => m.name);
  const yes = names("ja"), no = names("nein"), silent = names(undefined);
  const groups = ([["dabei", yes], [past ? "gefehlt" : "raus", no], ["ohne Antwort", silent]] as [string, string[]][]).filter(([, l]) => l.length);
  const { day, month } = dayParts(ev.starts_at);
  return (
    <li className={ev.cancelled ? "event off" : "event"}>
      <div className="date"><b>{day}</b>{month}</div>
      <div>
        <h3>{ev.title}</h3>
        <p className="hint">{ev.cancelled ? "Abgesagt" : <>{dayLong(ev.starts_at)}, {ev.starts_at.slice(11)} Uhr{ev.place && `, ${ev.place}`}</>}</p>
        {!ev.cancelled && <>
          {ev.note && <p className="hint">{ev.note}</p>}
          {!past && <Answer ev={ev} />}
          {silent.length === active.length ? <p className="hint">Noch keine Antworten</p> : <details className="people">
            <summary>{groups.map(([n, list]) => `${list.length} ${n}`).join(", ")}</summary>
            <dl>{groups.map(([n, list]) => <div key={n}><dt>{n[0]!.toUpperCase() + n.slice(1)}</dt><dd>{list.join(", ")}</dd></div>)}</dl>
          </details>}
        </>}
        {(writer || (fines && past && !ev.cancelled)) && <p className="actions low">
          {writer && <button type="button" onClick={() => open({ type: "event", id: ev.id })}>Bearbeiten</button>}
          {!ev.cancelled && <button type="button" aria-expanded={edit} onClick={() => setEdit(!edit)}>{edit ? "Fertig" : "Teilnahme"}</button>}
          {fines && past && !ev.cancelled && ev.kind === "kegeln" && <button type="button" onClick={() => open({ type: "slip", eventId: ev.id })}>Zettel</button>}
          {fines && past && !ev.cancelled && <button type="button" onClick={() => open({ type: "fine", eventId: ev.id })}>Einzelne Strafe</button>}
          {writer && past && needsSettle(s, ev) && <button type="button" className="primary" onClick={() => open({ type: "settle", eventId: ev.id })}>Abrechnen</button>}
        </p>}
        {edit && <><p className="hint">Tippen wechselt zwischen dabei und nicht dabei.</p>
          <div className="chips">{active.map((m) => <button type="button" key={m.id} aria-pressed={status(m.id) === "ja"} onClick={() => save("PUT", `rsvps/${ev.id}`, { member_id: m.id, status: status(m.id) === "ja" ? "nein" : "ja" })}>{m.name}</button>)}</div></>}
      </div>
    </li>
  );
}

export function Events({ sub }: { sub: string }) {
  const { s, writer, open } = useClub();
  const [limit, setLimit] = useState(4);
  // Heutige Termine stehen in beiden Listen: noch antworten und schon eintragen.
  const next = upcoming(s.events);
  const past = s.events.filter((e) => e.starts_at.slice(0, 10) <= today()).reverse();
  const party = birthdays(s.members, today());
  const first = next.find((e) => !e.cancelled), mealEvent = useMealEvent();
  const unsettled = past.filter((e) => needsSettle(s, e)).length;
  const add = writer && <button type="button" className="primary" onClick={() => open({ type: "event" })}>Neuer Termin</button>;
  const parts: Part[] = [
    { id: "kommende", name: "Kommende Termine", icon: "next", note: `${next.length} geplant`,
      body: next.length ? <ul className="events">{next.map((e) => <EventRow key={e.id} ev={e} past={false} />)}</ul> : <p className="hint">Es ist noch kein Termin geplant.</p> },
    { id: "essen", name: "Essen", icon: "meal", note: mealEvent ? `${mealList(s, mealEvent.id).dishes.length} Gerichte für ${dayMonth(mealEvent.starts_at)}` : "Noch kein Termin", body: <MealPage /> },
    { id: "vergangene", name: "Vergangene Termine", icon: "past", note: writer && unsettled ? `${unsettled} noch abzurechnen` : `${past.length} Termine`, body: <>
      {past.length ? <ul className="events">{past.slice(0, limit).map((e) => <EventRow key={e.id} ev={e} past />)}</ul> : <p className="hint">Hier erscheinen vergangene Termine.</p>}
      {past.length > limit && <button type="button" onClick={() => setLimit(limit + 8)}>Mehr anzeigen</button>}</> },
    { id: "geburtstage", name: "Geburtstage", icon: "cake", art: party[0] && <Avatar id={party[0].member.id} />, note: party[0] ? `${party[0].member.name}, ${party[0].date === today() ? "heute" : dayMonth(party[0].date)}` : "Noch keine eingetragen",
      body: party.length ? <ul className="events">{party.map(({ member, date, age }) => (
        <li className="event" key={member.id}><div className="date"><b>{dayParts(date).day}</b>{dayParts(date).month}</div>
          <div className="with"><Avatar id={member.id} /><span><h3>{member.name}</h3><p className="hint">{date === today() ? "Heute" : dayLong(date)}, wird {age}</p></span></div></li>))}</ul>
        : <p className="hint">Geburtstage trägt ein Admin beim Mitglied ein.</p> },
  ];
  return (
    <Page tab="termine" title="Termine" sub={sub} parts={parts} tools={sub === "kommende" && add}>
      <Top title="Termine">{add}</Top>
      <div className="grid"><section><h2>Als Nächstes</h2>
        {first ? <ul className="events"><EventRow ev={first} past={false} /></ul> : <p className="hint">Es ist noch kein Termin geplant.</p>}</section></div>
    </Page>
  );
}

const monthNames = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

export function Stats({ sub }: { sub: string }) {
  const { s, open } = useClub();
  const all = years(s);
  const [year, setYear] = useState(all[0]!);
  const [pen, setPen] = useState("");
  const [allKinds, setAllKinds] = useState(false);
  const fines = penaltiesIn(s.entries, year);
  const total = fines.reduce((n, e) => n + e.cents, 0);
  const kinds = byPenalty(fines, s.penalties);
  const evenings = pastEvenings(s.events, year);
  const att = attendance(s.members, evenings, s.rsvps);
  const rank = ranking(s.members, fines, pen);
  const known = kinds.filter((k) => k.id !== "frei");
  const shown = pen && !known.some((k) => k.id === pen) ? "" : pen;
  const throwers = specials(s.members, fines);
  const recent = evenings.slice(-7);
  const months = byMonth(fines, year);
  const dear = priciest(s.events, fines);
  const leaders = (list: { id: string; name: string; value: number }[]) => list.filter((b) => b.value === list[0]!.value);
  const winner = (list: { id: string; name: string; value: number }[]) => <><Faces of={leaders(list)} max={3} /><b>{join(leaders(list).map((b) => b.name))}</b></>;
  const join = (n: string[]) => (n.length > 2 ? `${n[0]} und ${n.length - 1} weitere` : n.join(" und "));
  const often = known.filter((k) => s.penalties.find((p) => p.id === k.id)?.scope === "einer").sort((a, b) => b.qty - a.qty)[0];
  const king = often ? ranking(s.members, fines, often.id) : [];
  const counted = new Set(tracked(evenings, s.rsvps).map((e) => e.id));
  const tidy = ranking(s.members, fines.filter((e) => counted.has(e.event_id!)), "").filter((b) => att.some((a) => a.id === b.id && a.was > 0))
    .map((b) => ({ ...b, value: b.value / att.find((a) => a.id === b.id)!.was })).sort((a, b) => a.value - b.value);
  const period = <Choice label="Zeitraum" value={year} options={[...all.map((y): [string, string] => [y, y]), ["", "Gesamt"]]} onChange={setYear} />;
  const none = <p className="hint">In diesem Zeitraum gibt es dazu noch keine Einträge.</p>;
  const parts: Part[] = [
    { id: "rangliste", name: "Rangliste", icon: "rank", note: "Wer zahlt am meisten?", body: !fines.length ? none : <>
            <label className="field"><span className="sr">Rangliste nach</span>
              <select id="rank-by" value={shown} onChange={(e) => setPen(e.target.value)}><option value="">Alle Strafen in Euro</option>{known.map((k) => <option key={k.id} value={k.id}>{k.name}, Anzahl</option>)}</select></label>
            <Ranking bars={shown === pen ? rank : ranking(s.members, fines, "")} format={shown ? (n) => `${n}×` : euro} /></> },
    { id: "rekorde", name: "Rekorde", icon: "cup", note: "Spitzenreiter und Brave", body: !fines.length ? none : <div className="titles">
            {often && <div><h3>Spitzenreiter {often.name}</h3><p>{winner(king)}{king[0]!.value}× {often.name}</p></div>}
            {!!tidy.length && <div><h3>Bravste Runde</h3><p>{winner(tidy)}{euro(Math.round(tidy[0]!.value))} je Abend</p></div>}
            {!!att.length && <div><h3>Dauerbrenner</h3><p>{winner(att)}{att[0]!.value} % der Abende dabei</p></div>}
            {dear && <div><h3>Teuerster Abend</h3><p><b>{dayShort(dear.event.starts_at)}</b>{euro(dear.cents)} Strafen</p></div>}</div> },
    { id: "vergleich", name: "Vergleich", icon: "people", note: "Zwei Spieler im Duell", body: <Compare year={year} /> },
    { id: "monate", name: "Strafen je Monat", icon: "columns", note: "Verlauf im Jahr", art: year && !!fines.length && <MiniColumns values={months} />, body: !year ? <p className="hint">Wähle oben ein Jahr, um die Monate zu sehen.</p> : !fines.length ? none : <Columns values={months} names={monthNames} format={euro} /> },
    { id: "arten", name: "Wofür gezahlt wird", icon: "coins", note: "Die teuersten Strafen", body: !fines.length ? none : <>
            <Bars stacked bars={kinds.slice(0, allKinds ? undefined : 8)} format={euro} detail={(b) => `${(b as (typeof kinds)[number]).qty}×`} />
            {kinds.length > 8 && <button type="button" className="link" onClick={() => setAllKinds(!allKinds)}>{allKinds ? "Weniger zeigen" : `Alle ${kinds.length} zeigen`}</button>}</> },
    { id: "abende", name: "Strafen je Abend", icon: "grid", note: "Spieler und Abende", body: !recent.length || !fines.length ? none : <>
            <p className="hint">Strafen in Euro. Je kräftiger, desto teurer. × bedeutet gefehlt.</p>
            <Heat members={s.members.filter((m) => m.active)} evenings={recent} fines={fines} was={(e, m) => !s.rsvps.some((r) => r.event_id === e) || s.rsvps.some((r) => r.event_id === e && r.member_id === m && r.status === "ja")} onPick={(id) => open({ type: "member", id })} /></> },
    { id: "wuerfe", name: "Kranz und alle Neune", icon: "star", note: "Die besten Würfe", body: !throwers.length ? none : <Bars bars={throwers} format={(n) => (n === 1 ? "1 Wurf" : `${n} Würfe`)} onPick={(id) => open({ type: "member", id })} /> },
    { id: "teilnahme", name: "Teilnahme", icon: "check", note: "Wer ist oft dabei?", body: !att.length ? none : <Bars bars={att} format={(n) => `${n} %`} detail={(b) => { const a = b as (typeof att)[number]; return `${a.was} von ${a.of}`; }} onPick={(id) => open({ type: "member", id })} /> },
  ];
  return (
    <Page tab="statistik" title="Statistik" sub={sub} parts={parts} tools={period}>
      <Top title="Statistik">{period}</Top>
      <section className="stats">
        <p className="figure"><strong><Count id={`strafen${year}`} value={total} format={euro} /></strong><span>Strafen {year || "insgesamt"}</span></p>
        {!!evenings.length && <p className="figure"><strong>{euro(Math.round(total / evenings.length))}</strong><span>Je Kegelabend</span></p>}
        {!!evenings.length && <p className="figure"><strong>{evenings.length}</strong><span>Kegelabende</span></p>}
      </section>
    </Page>
  );
}

export function ClubView({ sub }: { sub: string }) {
  const { s, me, writer, admin, open } = useClub();
  const [old, setOld] = useState(false);
  const members = s.members.filter((m) => m.active || old), penalties = s.penalties.filter((p) => p.active || old);
  const rules = s.club.info.split("\n").filter((l) => l.trim()).map((l) => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i), l.slice(i + 1).trim()] : [l, ""]; });
  const toggle = (list: { active: number }[], name: string) => list.some((x) => !x.active) && <button type="button" className="link" onClick={() => setOld(!old)}>{name} {old ? "ausblenden" : "zeigen"}</button>;
  const parts: Part[] = [
    { id: "mitglieder", name: "Mitglieder", icon: "people", note: `${s.members.filter((m) => m.active).length} Spieler`, art: <Faces of={s.members.filter((m) => m.active)} max={3} />, body: <>
          <ul className="rows">{members.map((m) => <li key={m.id} className={m.active ? "" : "off"}>
            <button type="button" onClick={() => open({ type: "member", id: m.id })}><Avatar id={m.id} /><span className="names"><b>{m.name}</b>{m.real_name && <small>{m.real_name}</small>}</span>{m.active ? <Badges of={m} /> : <span>Ehemalig</span>}</button>
            {admin && (s.dev || m.id === me.id || (m.role !== "admin" && !canFine(s, m) && !canCash(s, m))) && <EditButton label={`${m.name} verwalten`} onClick={() => open({ type: "editMember", id: m.id })} />}
          </li>)}</ul>
          {admin && <button type="button" onClick={() => open({ type: "editMember" })}>Mitglied hinzufügen</button>}
          {toggle(s.members, "Ehemalige")}</> },
    { id: "strafen", name: "Strafenkatalog", icon: "coins", note: `${s.penalties.filter((p) => p.active).length} Strafen`, body: <>
          {!penalties.length && <p className="hint">Noch keine Strafen angelegt.</p>}
          <div className="days">{[...Map.groupBy([...penalties].sort((a, b) => a.cents - b.cents || a.name.localeCompare(b.name, "de")), (p) => p.cents)].map(([cents, items]) => <details key={cents}>
          <summary><span><b>{euro(cents)}</b><small>{items.length === 1 ? items[0]!.name : `${items.length} Strafen`}</small></span></summary>
          <ul className="rows">{items.map((p) => <li key={p.id} className={p.active ? "" : "off"}>
            <div><b>{p.name}</b>{p.scope !== "einer" && <span>{p.scope === "alle" ? "zahlen alle" : "zahlen die anderen"}</span>}</div>
            {writer && <EditButton label={`${p.name} bearbeiten`} onClick={() => open({ type: "penalty", id: p.id })} />}
          </li>)}</ul></details>)}</div>
          {writer && <button type="button" onClick={() => open({ type: "penalty" })}>Strafe hinzufügen</button>}
          {toggle(s.penalties, "Alte Strafen")}</> },
    ...(rules.length ? [{ id: "regeln", name: "Regeln", icon: "rules" as const, note: "Kurz zusammengefasst", body: <dl className="rules">{rules.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl> }] : []),
  ];
  const extra: Tile[] = [
    { name: "Dein Profil", icon: "face", note: me.photo ? "Bild und Angaben" : "Bild hinzufügen", art: <Avatar id={me.id} />, onOpen: () => open({ type: "profile" }) },
    ...(admin ? [{ name: "Mitglieder einladen", icon: "invite" as const, note: s.members.some((m) => m.active && !m.claimed) ? `${s.members.filter((m) => m.active && !m.claimed).length} noch nicht dabei` : "Alle angemeldet", onOpen: () => open({ type: "invite" }) }] : []),
    ...(admin ? [{ name: "Club bearbeiten", icon: "edit" as const, note: "Name, Beitrag, Regeln", onOpen: () => open({ type: "club" }) }] : []),
    ...(admin && s.dev ? [{ name: "Entwicklerbereich", icon: "lock" as const, note: "Status und Rechte", onOpen: () => open({ type: "dev" }) }] : []),
  ];
  return (
    <Page tab="club" title="Club" sub={sub} parts={parts} extra={extra}>
      <Top title="Club">{!isDemo && <button type="button" onClick={async () => { await call("POST", "logout", {}).catch(() => {}); location.reload(); }}>Abmelden</button>}</Top>
    </Page>
  );
}
