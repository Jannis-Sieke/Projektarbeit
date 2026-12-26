import { useEffect, useState } from "react";
import { balances, euro, evening, parseEuro, pastEvenings, paypalLink } from "../shared/logic.ts";
import type { Payment } from "../shared/types.ts";
import { isDemo } from "./api.ts";
import { seenIds, setSeen } from "./once.ts";
import { Avatar } from "./live.tsx";
import { Dialog, Field, Form, dayShort, plain, useClub } from "./ui.tsx";

// Bleibt bis "Alles klar" oder zum nächsten Öffnen stehen, der Stempel schlägt aber nur einmal auf.
const news = new Map<string, Set<string>>();
let hit = "";
/** Neu gebuchte eigene Zahlungen mit "Bezahlt"-Stempel, je Gerät einmal. */
export function Paid() {
  const { s, me } = useClub();
  const [, again] = useState(0);
  const key = `bezahlt-${me.id}`, paid = s.entries.filter((e) => e.kind === "zahlung" && e.member_id === me.id), ids = paid.map((e) => e.id);
  // Beim ersten Öffnen gelten alte Zahlungen als gesehen. Der Entwurf zeigt die letzte, damit man den Stempel sieht.
  const known = new Set(seenIds(key) ?? (isDemo ? ids.slice(1) : ids)), kept = news.get(me.id);
  const fresh = paid.filter((e) => kept?.has(e.id) || !known.has(e.id)), now = fresh.map((e) => e.id).join();
  const all = ids.join();
  useEffect(() => { news.set(me.id, new Set(now ? now.split(",") : [])); setSeen(key, all ? all.split(",") : []); }, [now, all, key, me.id]);
  if (!fresh.length) return null;
  const owed = balances(s.entries).get(me.id) ?? 0;
  return (
    <section className="paid">
      <h2>{fresh.length === 1 ? "Deine Zahlung ist bestätigt" : `${fresh.length} Zahlungen sind bestätigt`}</h2>
      <p className="sum"><strong>{euro(fresh.reduce((n, e) => n + e.cents, 0))}</strong><span className={hit === me.id + now ? "stamp" : "stamp hit"} onAnimationEnd={() => { hit = me.id + now; }}>Bezahlt</span></p>
      <p className="hint">{owed > 0 ? `Noch offen: ${euro(owed)}` : "Damit ist bei dir nichts mehr offen."}</p>
      <button type="button" className="link" onClick={() => { news.delete(me.id); again((n) => n + 1); }}>Alles klar</button>
    </section>
  );
}

/** Eigener offener Betrag und der Stand der gemeldeten Zahlung. */
export function MyPayment() {
  const { s, me, open, save } = useClub();
  const owed = balances(s.entries).get(me.id) ?? 0;
  const mine = s.payments.filter((p) => p.member_id === me.id), waiting = mine.find((p) => p.state === "offen");
  const refused = mine[0]?.state === "abgelehnt" ? mine[0] : undefined;
  if (owed <= 0 && !waiting) return null;
  return (
    <section>
      <h2>{waiting ? "Zahlung wird geprüft" : "Bezahlen"}</h2>
      {waiting ? <>
        <p><b>{euro(waiting.cents)}</b> gemeldet am {dayShort(waiting.date)}. Sobald der Kassenwart das bestätigt, sinkt dein offener Betrag.</p>
        <button type="button" className="link" onClick={() => save("DELETE", `payments/${waiting.id}`, {}, "Meldung zurückgezogen")}>Meldung zurückziehen</button>
      </> : <>
        {refused && <p className="warn">Deine Meldung über {euro(refused.cents)} wurde nicht bestätigt{refused.reason ? `: ${refused.reason}` : "."}</p>}
        <p>Du hast noch <b>{euro(owed)}</b> offen.</p>
        {s.club.paypal ? <p className="actions"><button type="button" onClick={() => open({ type: "pay" })}>Mit PayPal bezahlen</button></p>
          : <p className="hint">Bezahlen geht, sobald der PayPal-Link des Clubs hinterlegt ist.</p>}
      </>}
    </section>
  );
}

function Copy({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState("");
  // Ohne Zugriff auf die Zwischenablage bleibt der Text zum Abtippen sichtbar.
  const copy = () => navigator.clipboard?.writeText(text).then(() => setDone(text), () => {});
  return <button type="button" aria-label={`${label} ${text} kopieren`} onClick={copy}><small>{label}</small><b>{text}</b><span role="status">{done === text ? "Kopiert" : "Kopieren"}</span></button>;
}

export function PaySheet({ onClose }: { onClose: () => void }) {
  const { s, me, save } = useClub();
  const owed = Math.max(0, balances(s.entries).get(me.id) ?? 0);
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(owed ? plain(owed) : "");
  const [went, setWent] = useState(false);
  const cents = parseEuro(amount), paypal = s.club.paypal;
  const toPayPal = () => setWent(true);
  return (
    <Dialog title="Mit PayPal bezahlen" onClose={onClose}>
      <p>Der Kassenwart prüft, ob das Geld bei PayPal angekommen ist. Erst danach zählt es als bezahlt.</p>
      <Form label={cents ? `Ich habe ${euro(cents)} gesendet` : "Ich habe gesendet"} disabled={!cents} onSubmit={async () => { if (await save("POST", "payments", { id, cents, note: "" }, "Zahlung gemeldet")) onClose(); }}>
        <Field label="Betrag in Euro" hint={amount && cents === null ? "Bitte so eingeben: 12,50" : `Offen sind ${euro(owed)}. Du kannst auch nur einen Teil bezahlen.`}><input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" /></Field>
        <div className="paypal">
          <p><b>1.</b> Geld senden</p>
          {!cents || isDemo ? <button type="button" disabled={!cents} onClick={toPayPal}>PayPal öffnen</button>
            : <a className="button" href={paypalLink(paypal, cents)} target="_blank" rel="noopener noreferrer" onClick={toPayPal}>PayPal öffnen</a>}
          <p className="hint" role="status">{went && isDemo ? "In der fertigen App öffnet sich jetzt PayPal mit diesem Betrag." : "Prüfe dort Empfänger und Betrag, bevor du sendest."}</p>
          <div className="copy"><p>Fehlt in PayPal etwas? Dann kopiere es hier:</p>
            <Copy label="Empfänger" text={`@${paypal}`} />{!!cents && <Copy label="Betrag" text={plain(cents)} />}</div>
          <p><b>2.</b> Danach hier bestätigen, dass du gesendet hast</p>
        </div>
      </Form>
    </Dialog>
  );
}

function Check({ p }: { p: Payment }) {
  const { s, save } = useClub();
  const [no, setNo] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const name = s.members.find((m) => m.id === p.member_id)?.name ?? "", owed = balances(s.entries).get(p.member_id) ?? 0, rest = owed - p.cents;
  const send = async (ok: boolean) => { setBusy(true); await save("PUT", `payments/${p.id}`, { ok, reason: ok ? "" : reason }, ok ? `${name}: ${euro(p.cents)} bestätigt` : `${name}: Meldung abgelehnt`); setBusy(false); };
  return (
    <li className="check">
      <p className="with"><Avatar id={p.member_id} big /><span><b>{name}</b><small>{dayShort(p.date)}{p.note && `, ${p.note}`}</small></span><strong className="num">{euro(p.cents)}</strong></p>
      <p className="hint">{rest === 0 ? `Passt genau zum offenen Betrag von ${euro(Math.max(0, owed))}.` : rest > 0 ? `Offen sind ${euro(owed)}. Danach bleiben ${euro(rest)}.` : `Offen sind ${euro(Math.max(0, owed))}. Der Rest wird Guthaben.`}</p>
      {no ? <>
        <Field label="Grund" hint={`${name} sieht ihn.`}><input id={`no-${p.id}`} maxLength={80} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Zum Beispiel: noch nicht angekommen" /></Field>
        <p className="actions"><button type="button" disabled={busy} onClick={() => send(false)}>Ablehnen und melden</button><button type="button" className="quiet" onClick={() => setNo(false)}>Zurück</button></p>
      </> : <p className="actions"><button type="button" className="primary" disabled={busy} aria-label={`${name}: Zahlung bestätigen`} onClick={() => send(true)}>Geld ist da</button><button type="button" disabled={busy} aria-label={`${name}: Zahlung ablehnen`} onClick={() => setNo(true)}>Ablehnen</button></p>}
    </li>
  );
}

/** Arbeitsliste des Kassenwarts. */
export function Checks() {
  const { s } = useClub();
  const waiting = s.payments.filter((p) => p.state === "offen"), done = s.payments.filter((p) => p.state !== "offen").slice(0, 10);
  const name = (id: string | null) => s.members.find((m) => m.id === id)?.name ?? "";
  return (
    <>
      {waiting.length ? <ul className="checks">{waiting.map((p) => <Check key={p.id} p={p} />)}</ul> : <p className="hint">Gerade wartet keine Zahlung auf dich.</p>}
      {!!done.length && <><h2>Zuletzt geprüft</h2>
        <ul className="entries">{done.map((p) => <li key={p.id}><span><b>{name(p.member_id)}</b><small>{p.state === "bestaetigt" ? "Bestätigt" : "Abgelehnt"} von {name(p.checked_by)}{p.reason && `: ${p.reason}`}</small></span><span className={p.state === "bestaetigt" ? "num plus" : "num"}>{euro(p.cents)}</span></li>)}</ul></>}
    </>
  );
}

const count = (n: number) => (n === 1 ? "1 Strafe" : `${n} Strafen`);
/** Der letzte Abend, für den Strafen eingetragen sind. */
export function useLastFined() {
  const { s } = useClub();
  return pastEvenings(s.events, "").filter((e) => s.entries.some((x) => x.kind === "strafe" && x.event_id === e.id));
}

/** Eigene Gesamtstrafe vom letzten Abend, aus den einzelnen Strafen summiert. */
export function MyEvening() {
  const { s, me, open } = useClub();
  const last = useLastFined().at(-1);
  if (!last) return null;
  const mine = evening(s.entries, last.id).find((x) => x.id === me.id), items = mine?.items ?? [];
  return (
    <section className="tally">
      <h2>Deine Strafen vom {dayShort(last.starts_at)}</h2>
      <p className="figure"><strong>{euro(mine?.total ?? 0)}</strong><span>{items.length ? `Gesamt aus ${count(mine!.count)}` : "Du bist ohne Strafe geblieben"}</span></p>
      {!!items.length && <Items items={items} />}
      <p className="actions"><button type="button" onClick={() => open({ type: "recap", eventId: last.id })}>Rückblick ansehen</button></p>
      <a className="link" href="#start/abend">Strafen von allen ansehen</a>
    </section>
  );
}
const Items = ({ items }: { items: { label: string; qty: number; cents: number }[] }) => (
  <ul className="items">{items.map((x) => <li key={x.label}><span>{x.qty} × {x.label}</span><span className="num">{euro(x.cents)}</span></li>)}</ul>
);

/** Gesamtstrafe aller Spieler an einem Abend. Antippen zeigt die einzelnen Strafen. */
export function EveningAll() {
  const { s, open } = useClub();
  const evenings = useLastFined().reverse();
  const [id, setId] = useState(evenings[0]?.id ?? "");
  if (!evenings.length) return <p className="hint">Hier stehen die Strafen, sobald der Schriftführer sie eingetragen hat.</p>;
  const list = evening(s.entries, id).map((x) => ({ ...x, name: s.members.find((m) => m.id === x.id)?.name ?? "" })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "de"));
  return (
    <>
      <select id="evening" aria-label="Kegelabend" value={id} onChange={(e) => setId(e.target.value)}>{evenings.map((e) => <option key={e.id} value={e.id}>{e.title}, {dayShort(e.starts_at)}</option>)}</select>
      <p className="figure"><strong>{euro(list.reduce((n, x) => n + x.total, 0))}</strong><span>Zusammen</span></p>
      {!!list.length && <p className="actions"><button type="button" onClick={() => open({ type: "recap", eventId: id })}>Rückblick ansehen</button></p>}
      <div className="days sums">{list.map((x) => (
        <details key={x.id}><summary><Avatar id={x.id} /><span><b>{x.name}</b><small>{count(x.count)}</small></span><span className="num">{euro(x.total)}</span></summary><Items items={x.items} /></details>))}</div>
    </>
  );
}
