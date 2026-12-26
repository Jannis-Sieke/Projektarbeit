import type { ClubEvent, Entry, Member, Penalty, Role, Rsvp, State } from "./types.ts";

export const canWrite = (role: Role) => role === "admin" || role === "pflege";
/** Strafen trägt nur ein, wer einen Status mit diesem Recht hat, und der Besitzer. */
export const canFine = (s: State, m: Member) => m.id === s.club.owner_id || s.statuses.some((x) => x.fines && m.status_ids.includes(x.id));
/** Zahlungen prüft und bucht nur, wer einen Status mit diesem Recht hat, und der Besitzer. */
export const canCash = (s: State, m: Member) => m.id === s.club.owner_id || s.statuses.some((x) => x.cash && m.status_ids.includes(x.id));
/** Clubdateien ohne eigene Angabe: Diese Status bringen ihre Funktion mit. */
export const rightsByName = (name: string) => ({ fines: Number(name === "Schriftführer"), cash: Number(name === "Kassenwart"), meals: Number(name === "Vorstand") });
/** Die Essensliste kopiert, wer einen Status mit diesem Recht hat, und der Besitzer. */
export const canMeals = (s: State, m: Member) => m.id === s.club.owner_id || s.statuses.some((x) => x.meals && m.status_ids.includes(x.id));

/** Gesamtstrafe je Mitglied an einem Abend, mit den einzelnen Strafen dahinter. */
export function evening(entries: Entry[], eventId: string) {
  const own = Map.groupBy(entries.filter((e) => e.kind === "strafe" && e.event_id === eventId && e.member_id), (e) => e.member_id!);
  return [...own].map(([id, list]) => {
    const items = [...Map.groupBy(list, (e) => e.label)].map(([label, x]) => ({ label, qty: x.reduce((n, e) => n + e.qty, 0), cents: x.reduce((n, e) => n + e.cents, 0) })).sort((a, b) => b.cents - a.cents);
    return { id, items, count: items.reduce((n, x) => n + x.qty, 0), total: items.reduce((n, x) => n + x.cents, 0) };
  });
}

const berlin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
/** Heutiges Datum in Deutschland, unabhängig von der Zeitzone des Servers. */
export const today = (now = new Date()) =>
  berlin.format(now);

const money = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const euro = (cents: number) => money.format(cents / 100);

/** "12,50", "12.5", "1.234,50 €" -> Cent. Ungültiges ergibt null. */
export function parseEuro(text: string): number | null {
  let t = text.replace(/[€\s]/g, "");
  if (t.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const sum = (list: Entry[]) => list.reduce((n, e) => n + e.cents, 0);

/** Offener Betrag je Mitglied. Positiv: schuldet Geld. Negativ: Guthaben. */
export function balances(entries: Entry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (!e.member_id) continue;
    out.set(e.member_id, (out.get(e.member_id) ?? 0) + (e.kind === "zahlung" ? -e.cents : e.cents));
  }
  return out;
}

/** Tatsächlich vorhandenes Geld. Offene Strafen zählen erst, wenn sie bezahlt sind. */
export const cash = (entries: Entry[]) =>
  entries.reduce((n, e) =>
    e.kind === "zahlung" || e.kind === "einnahme" ? n + e.cents : e.kind === "ausgabe" ? n - e.cents : n, 0);

/** year "" bedeutet: gesamter Zeitraum. */
export const penaltiesIn = (entries: Entry[], year: string) =>
  entries.filter((e) => e.kind === "strafe" && e.date.startsWith(year));

export const years = (s: State) =>
  [...new Set([...s.entries.map((e) => e.date.slice(0, 4)), today().slice(0, 4)])].sort().reverse();

export interface Bar { id: string; name: string; value: number }
const desc = (a: Bar, b: Bar) => b.value - a.value || a.name.localeCompare(b.name, "de");

/** Rangliste je Mitglied: Betrag aller Strafen oder Anzahl einer bestimmten Strafe. */
export function ranking(members: Member[], fines: Entry[], penaltyId: string): Bar[] {
  const list = penaltyId ? fines.filter((e) => e.penalty_id === penaltyId) : fines;
  return members
    .map((m) => {
      const own = list.filter((e) => e.member_id === m.id);
      return { id: m.id, name: m.name, value: penaltyId ? own.reduce((n, e) => n + e.qty, 0) : sum(own) };
    })
    .filter((b) => b.value > 0 || members.find((m) => m.id === b.id)!.active)
    .sort(desc);
}

export function byPenalty(fines: Entry[], catalog: Penalty[]): (Bar & { qty: number })[] {
  const out = new Map<string, Bar & { qty: number }>();
  for (const e of fines) {
    const key = e.penalty_id ?? "frei";
    const b = out.get(key) ?? { id: key, name: catalog.find((p) => p.id === e.penalty_id)?.name ?? "Sonstige", value: 0, qty: 0 };
    b.value += e.cents;
    b.qty += e.qty;
    out.set(key, b);
  }
  return [...out.values()].sort(desc);
}

export function byMonth(fines: Entry[], year: string): number[] {
  const out = Array<number>(12).fill(0);
  for (const e of fines) if (e.date.startsWith(year)) out[Number(e.date.slice(5, 7)) - 1]! += e.cents;
  return out;
}

export const pastEvenings = (events: ClubEvent[], year: string, now = today()) =>
  events.filter((e) => e.kind === "kegeln" && !e.cancelled && e.starts_at.startsWith(year) && e.starts_at.slice(0, 10) <= now);

/** Die nächsten Geburtstage der Aktiven, je Mitglied einer. Wer am 29. Februar hat, feiert sonst am 28. */
export function birthdays(members: Member[], from: string) {
  return members.filter((m) => m.active && m.birthday).map((m) => {
    const on = (y: number) => (m.birthday.endsWith("-02-29") && (y % 4 || (!(y % 100) && y % 400)) ? `${y}-02-28` : `${y}${m.birthday.slice(4)}`);
    const year = Number(from.slice(0, 4)), date = on(year) >= from ? on(year) : on(year + 1);
    return { member: m, date, age: Number(date.slice(0, 4)) - Number(m.birthday.slice(0, 4)) };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.member.name.localeCompare(b.member.name, "de"));
}

/** Abende, für die eine Teilnahme eingetragen ist. Aus der alten Tabelle übernommene haben keine. */
export const tracked = (evenings: ClubEvent[], rsvps: Rsvp[]) => {
  const known = new Set(rsvps.map((r) => r.event_id));
  return evenings.filter((e) => known.has(e.id));
};

/** Teilnahmequote in Prozent, gezählt ab Eintritt. Grundlage sind die Zusagen. */
export function attendance(members: Member[], all: ClubEvent[], rsvps: Rsvp[]): (Bar & { was: number; of: number })[] {
  const evenings = tracked(all, rsvps);
  const yes = new Set(rsvps.filter((r) => r.status === "ja").map((r) => `${r.event_id}|${r.member_id}`));
  return members
    .filter((m) => m.active)
    .map((m) => {
      const mine = evenings.filter((e) => e.starts_at.slice(0, 10) >= m.joined);
      const was = mine.filter((e) => yes.has(`${e.id}|${m.id}`)).length;
      return { id: m.id, name: m.name, was, of: mine.length, value: mine.length ? Math.round((was / mine.length) * 100) : 0 };
    })
    .filter((b) => b.of > 0)
    .sort(desc);
}

/** Teuerster Abend im Zeitraum, gemessen an den Strafen. */
export function priciest(events: ClubEvent[], fines: Entry[]): { event: ClubEvent; cents: number } | null {
  let best: { event: ClubEvent; cents: number } | null = null;
  for (const event of events) {
    const cents = sum(fines.filter((e) => e.event_id === event.id));
    if (cents > (best?.cents ?? 0)) best = { event, cents };
  }
  return best;
}

/** Wer an einem Termin dabei ist. Ohne gepflegte Teilnahme gelten alle aktiven Mitglieder. */
export function present(s: State, eventId: string): string[] {
  const active = s.members.filter((m) => m.active).map((m) => m.id);
  const yes = active.filter((id) => s.rsvps.some((r) => r.event_id === eventId && r.member_id === id && r.status === "ja"));
  return yes.length ? yes : active;
}

/** Zeilen und Spalten wie auf dem Papierzettel. Ohne hinterlegten Zettel alle Strafen, die einer allein zahlt. */
export const slipRows = (penalties: Penalty[]) => {
  const on = penalties.filter((p) => p.active), fixed = on.filter((p) => p.slip).sort((a, b) => a.slip - b.slip);
  return fixed.length ? fixed : on.filter((p) => p.scope === "einer").sort((a, b) => a.cents - b.cents || a.name.localeCompare(b.name, "de"));
};
export const slipColumns = (members: Member[]) =>
  members.filter((m) => m.active).sort((a, b) => (a.slip || 999) - (b.slip || 999) || a.name.localeCompare(b.name, "de"));

export type NewEntry = Omit<Entry, "created_by">;

/** Baut die Buchungen für Strafen, auch wenn andere als der Verursacher zahlen. */
export function fineEntries(o: {
  who: string[]; present: string[]; penalties: Penalty[]; count: Record<string, number>; royal: boolean;
  eventId: string; date: string; batch: string;
}): NewEntry[] {
  const out: NewEntry[] = [];
  const push = (p: Penalty, payer: string, cause: string | null, group: string | null) => {
    const qty = o.count[p.id]!;
    out.push({
      id: `${o.batch}-${out.length}`, kind: "strafe", member_id: payer, event_id: o.eventId || null, penalty_id: p.id,
      label: o.royal ? `${p.name} (Königspartie)` : p.name, qty, cents: qty * p.cents * (o.royal ? 2 : 1), date: o.date, cause_id: cause, group_id: group,
    });
  };
  o.penalties.filter((p) => o.count[p.id]).forEach((p, i) => o.who.forEach((w, j) => {
    if (p.scope === "einer") return push(p, w, null, null);
    for (const payer of o.present) if (p.scope === "alle" || payer !== w) push(p, payer, w, `${o.batch}-g${i}-${j}`);
  }));
  return out;
}

const AVERAGE = "Durchschnitt (gefehlt)";
/** Ob der Monatsbeitrag für den Monat eines Datums schon gebucht ist. */
export const hasDues = (entries: Entry[], member: string, date: string) =>
  entries.some((e) => e.kind === "beitrag" && e.member_id === member && e.label !== AVERAGE && e.date.slice(0, 7) === date.slice(0, 7));

/** Offener Kegelabend: noch nicht abgerechnet, und es gibt etwas zu buchen. */
export const needsSettle = (s: State, ev: ClubEvent) => {
  if (ev.cancelled || ev.kind !== "kegeln") return false;
  const month = ev.starts_at.slice(0, 7), dues = s.entries.filter((e) => e.kind === "beitrag");
  if (dues.some((e) => e.event_id === ev.id)) return false;
  const paid = new Set(dues.filter((e) => e.label !== AVERAGE && e.date.slice(0, 7) === month).map((e) => e.member_id));
  const here = new Set(s.rsvps.filter((r) => r.event_id === ev.id && r.status === "ja").map((r) => r.member_id));
  return s.members.some((m) => m.active && (!paid.has(m.id) || !here.has(m.id)));
};

/** Entschuldigt gefehlt, als Notfall befreit, oder mit einer Strafe wie "Unnötiges Abmelden". */
export type Absence = "entschuldigt" | "befreit" | Penalty;

/**
 * Rechnet einen Kegelabend ab. Der Beitrag gilt je Monat: Er wird nur gebucht, wenn er noch fehlt.
 * Wer nicht da war, zahlt außerdem den Durchschnitt der Strafen der Anwesenden.
 */
export function settle(o: { entries: Entry[]; present: string[]; absent: Record<string, Absence>; dues: number; event: ClubEvent; batch: string }) {
  const here = new Set(o.present), date = o.event.starts_at.slice(0, 10);
  const month = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  const total = sum(o.entries.filter((e) => e.kind === "strafe" && e.event_id === o.event.id && here.has(e.member_id!)));
  const average = o.present.length ? Math.round(total / o.present.length) : 0;
  const entries: NewEntry[] = [];
  const add = (kind: Entry["kind"], member_id: string, label: string, cents: number, penalty_id: string | null = null) => {
    if (cents > 0) entries.push({ id: `${o.batch}-${entries.length}`, kind, member_id, event_id: o.event.id, penalty_id, label, qty: 1, cents, date, cause_id: null, group_id: null });
  };
  for (const id of [...o.present, ...Object.keys(o.absent)]) if (!hasDues(o.entries, id, date)) add("beitrag", id, `Beitrag ${month}`, o.dues);
  for (const [id, how] of Object.entries(o.absent)) {
    if (how === "befreit") continue;
    add("beitrag", id, AVERAGE, average);
    if (how !== "entschuldigt") add("strafe", id, how.name, how.cents, how.id);
  }
  return { average, entries };
}

/** Kassenstand nach jedem Tag mit Geldbewegung. */
export function cashHistory(entries: Entry[]): { date: string; value: number }[] {
  const days = new Map<string, Entry[]>();
  for (const e of entries) if (e.kind !== "strafe" && e.kind !== "beitrag") days.set(e.date, [...(days.get(e.date) ?? []), e]);
  let value = 0;
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, value: (value += cash(list)) }));
}

/** Besondere Würfe (Kranz, alle Neune) je Werfer. Ein Wurf zählt einmal, egal wie viele zahlen. */
export function specials(members: Member[], fines: Entry[]): Bar[] {
  const seen = new Set<string>(), count = new Map<string, number>();
  for (const e of fines) {
    if (!e.cause_id || !e.group_id || seen.has(e.group_id)) continue;
    seen.add(e.group_id);
    count.set(e.cause_id, (count.get(e.cause_id) ?? 0) + e.qty);
  }
  return [...count].map(([id, value]) => ({ id, value, name: members.find((m) => m.id === id)?.name ?? "" })).sort(desc);
}

/** Name aus einem PayPal.Me-Link oder direkt eingegeben. null, wenn es keiner ist. */
export const paypalName = (text: string) =>
  /^(?:(?:https?:\/\/)?(?:www\.)?(?:paypal\.me\/|paypal\.com\/paypalme\/))?@?([a-z0-9]{1,20})\/?$/i.exec(text.trim())?.[1] ?? null;
/**
 * Öffnet PayPal mit eingetragenem Empfänger und Betrag. Ohne "EUR" am Ende: Damit verliert die PayPal-App beides.
 * PayPal nimmt dann die Währung des Empfängerkontos.
 */
export const paypalLink = (name: string, cents: number) => `https://paypal.me/${name}/${(cents / 100).toFixed(2)}`;

/** Essen soll eine Woche vorher angemeldet sein. */
export const mealDeadline = (ev: ClubEvent) => new Date(Date.parse(ev.starts_at.slice(0, 10)) - 7 * 864e5).toISOString().slice(0, 10);

/** Essensliste eines Termins. Wer abgesagt hat, isst nicht mit, auch wenn schon ein Gericht eingetragen war. */
export function mealList(s: Pick<State, "members" | "rsvps" | "meals">, eventId: string) {
  const no = new Set(s.rsvps.filter((r) => r.event_id === eventId && r.status === "nein").map((r) => r.member_id));
  const dish = new Map(s.meals.filter((x) => x.event_id === eventId).map((x) => [x.member_id, x.dish]));
  const active = s.members.filter((m) => m.active), here = active.filter((m) => !no.has(m.id));
  return { dishes: here.filter((m) => dish.has(m.id)).map((m) => ({ m, dish: dish.get(m.id)! })), open: here.filter((m) => !dish.has(m.id)), out: active.filter((m) => no.has(m.id)) };
}

/** "16-19 Uhr": Beginn und drei Stunden später, Minuten nur, wenn es welche gibt. */
const mealTime = (start: string) => {
  const [h, m] = start.split(":").map(Number) as [number, number], at = (n: number) => `${n % 24}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
  return `${at(h)}-${at(h + 3)} Uhr`;
};

/** Text für das Lokal: ohne Namen, gleiche Gerichte gezählt. Groß- und Kleinschreibung und doppelte Leerzeichen sind egal. */
export function mealText(s: Pick<State, "members" | "rsvps" | "meals" | "club">, ev: ClubEvent) {
  const { dishes } = mealList(s, ev.id), clean = (d: string) => d.trim().replace(/\s+/g, " ");
  const day = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${ev.starts_at.slice(0, 10)}T12:00:00Z`));
  const counted = [...Map.groupBy(dishes, (x) => clean(x.dish).toLocaleLowerCase("de"))].map(([, list]) => ({ n: list.length, dish: clean(list[0]!.dish) }))
    .sort((a, b) => b.n - a.n || a.dish.localeCompare(b.dish, "de"));
  return [`Essen KC ${s.club.name}`, `${day}, ${mealTime(ev.starts_at.slice(11))}`, "", ...counted.map((x) => `${x.n}x ${x.dish}`), "", `Zusammen: ${dishes.length} ${dishes.length === 1 ? "Gericht" : "Gerichte"}`].join("\n");
}

/** Zahlen zum Rückblick auf einen Abend. Übernommene Summen ohne Einzelstrafen zählen nur im Betrag. */
export function recap(s: Pick<State, "events" | "entries">, eventId: string, me: string) {
  const fines = s.entries.filter((e) => e.kind === "strafe" && e.member_id), here = fines.filter((e) => e.event_id === eventId);
  const people = evening(s.entries, eventId).filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const qty = (list: Entry[]) => list.reduce((n, e) => n + (e.penalty_id ? e.qty : 0), 0);
  const total = sum(here), top = people[0]?.total ?? 0;
  const day = s.events.find((e) => e.id === eventId)?.starts_at ?? "";
  const before = pastEvenings(s.events, "").filter((e) => e.starts_at < day && fines.some((f) => f.event_id === e.id)).at(-1);
  // Was andere für einen Wurf zahlen, ist keine eigene Strafe und zählt hier extra.
  const own = Map.groupBy(here.filter((e) => e.penalty_id && !e.group_id), (e) => e.penalty_id!);
  const common = [...own.values()].map((list) => ({ list, qty: qty(list) })).sort((a, b) => b.qty - a.qty)[0];
  const each = common ? [...Map.groupBy(common.list, (e) => e.member_id!)].map(([id, list]) => ({ id, qty: qty(list) })).sort((a, b) => b.qty - a.qty) : [];
  const shot = [...Map.groupBy(here.filter((e) => e.group_id && e.cause_id), (e) => e.group_id!).values()].map((l) => ({ id: l[0]!.cause_id!, label: l[0]!.label, cents: sum(l) })).sort((a, b) => b.cents - a.cents)[0];
  const mine = people.find((x) => x.id === me);
  return {
    total, count: qty(here), payers: people.length, average: people.length ? Math.round(total / people.length) : 0,
    before: before ? sum(fines.filter((e) => e.event_id === before.id)) : null,
    kings: people.filter((x) => x.total === top).map((x) => x.id), top,
    often: common && common.qty > 1 ? { label: common.list[0]!.label.replace(/ \(Königspartie\)$/, ""), qty: common.qty, most: each[0]!.qty, ids: each.filter((x) => x.qty === each[0]!.qty).map((x) => x.id) } : null,
    shot: shot ?? null,
    mine: mine ? { total: mine.total, count: qty(here.filter((e) => e.member_id === me)), place: 1 + people.filter((x) => x.total > mine.total).length } : null,
  };
}

export interface DuelRow { label: string; format: "euro" | "%" | "zahl" | "text"; sides: [DuelSide, DuelSide] }
interface DuelSide { value: number; note: string }
/** Zwei Mitglieder im Vergleich. Zeilen ohne Angaben bei beiden fallen weg. */
export function duel(s: State, ids: [string, string], year: string): DuelRow[] {
  const all = penaltiesIn(s.entries, year), att = attendance(s.members, pastEvenings(s.events, year), s.rsvps), shots = specials(s.members, all);
  const [a, b] = ids.map((id) => {
    const own = all.filter((e) => e.member_id === id);
    const nights = [...Map.groupBy(own.filter((e) => e.event_id), (e) => e.event_id!).values()].map((l) => ({ cents: sum(l), date: l[0]!.date })).sort((x, y) => y.cents - x.cents);
    const often = byPenalty(own.filter((e) => e.penalty_id && !e.group_id), s.penalties).sort((x, y) => y.qty - x.qty)[0], was = att.find((x) => x.id === id);
    return [
      { value: sum(own), note: "" }, { value: nights.length ? Math.round(nights.reduce((n, x) => n + x.cents, 0) / nights.length) : 0, note: "" }, { value: nights[0]?.cents ?? 0, note: nights[0]?.date ?? "" },
      { value: was?.value ?? 0, note: was ? `${was.was} von ${was.of}` : "" }, { value: often?.qty ?? 0, note: often?.name ?? "" }, { value: shots.find((x) => x.id === id)?.value ?? 0, note: "" },
    ];
  }) as [DuelSide[], DuelSide[]];
  const rows: [string, DuelRow["format"]][] = [["Strafen gesamt", "euro"], ["Schnitt je Abend mit Strafen", "euro"], ["Teuerster Abend", "euro"], ["Teilnahme", "%"], ["Häufigste Strafe", "text"], ["Kranz und alle Neune", "zahl"]];
  return rows.map(([label, format], i): DuelRow => ({ label, format, sides: [a[i]!, b[i]!] })).filter((r, i) => i === 0 || r.sides.some((x) => x.value || x.note));
}
