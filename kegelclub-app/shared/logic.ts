import type { ClubEvent, Entry, Member, Role, Rsvp, State } from "./types.ts";

export const canWrite = (role: Role) => role === "admin" || role === "pflege";

/** Heutiges Datum in Deutschland, unabhängig von der Zeitzone des Servers. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(now);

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

export function byPenalty(fines: Entry[]): (Bar & { qty: number })[] {
  const out = new Map<string, Bar & { qty: number }>();
  for (const e of fines) {
    const key = e.penalty_id ?? "frei";
    const b = out.get(key) ?? { id: key, name: e.penalty_id ? e.label : "Sonstige", value: 0, qty: 0 };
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

/** Teilnahmequote in Prozent, gezählt ab Eintritt. Grundlage sind die Zusagen. */
export function attendance(members: Member[], evenings: ClubEvent[], rsvps: Rsvp[]): (Bar & { was: number; of: number })[] {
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
