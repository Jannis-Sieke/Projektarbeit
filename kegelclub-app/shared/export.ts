import { balances, cash, today } from "./logic.ts";
import type { EntryKind, State } from "./types.ts";
import type { Cell, Sheet } from "./xlsx.ts";

const kinds: Record<EntryKind, string> = { strafe: "Strafe", beitrag: "Beitrag", zahlung: "Zahlung", einnahme: "Einnahme", ausgabe: "Ausgabe" };

/** Kasse als Tabelle: Kontostand je Mitglied und das ganze Kassenbuch. */
export function clubSheets(s: Pick<State, "club" | "members" | "events" | "entries">): Sheet[] {
  const owed = balances(s.entries), name = new Map(s.members.map((m) => [m.id, m.name])), event = new Map(s.events.map((e) => [e.id, `${e.title} ${e.starts_at.slice(0, 10).split("-").reverse().join(".")}`]));
  const sum = (kind: EntryKind, id?: string) => ({ eur: s.entries.reduce((n, e) => (e.kind === kind && (!id || e.member_id === id) ? n + e.cents : n), 0) });
  const people = s.members.filter((m) => m.active || owed.get(m.id)).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const all = [...owed.values()].reduce((n, x) => n + x, 0);
  const overview: Cell[][] = [
    [`Kasse ${s.club.name}`], ["Stand", { date: today() }], ["In der Kasse", { eur: cash(s.entries) }], [],
    ["Name", "Strafen", "Beiträge", "Bezahlt", "Offen"],
    ...people.map((m) => [m.name, sum("strafe", m.id), sum("beitrag", m.id), sum("zahlung", m.id), { eur: owed.get(m.id) ?? 0 }]),
  ];
  const book: Cell[][] = [
    ["Datum", "Art", "Name", "Bezeichnung", "Anzahl", "Betrag", "Kasse", "Termin", "Eingetragen von"],
    ...s.entries.map((e): Cell[] => [{ date: e.date }, kinds[e.kind], name.get(e.member_id ?? "") ?? "", e.label, e.qty, { eur: e.cents },
      // Nur was wirklich in die Kasse kommt oder sie verlässt. Die Summe der Spalte ist der Kassenstand.
      cash([e]) ? { eur: cash([e]) } : null, event.get(e.event_id ?? "") ?? "", name.get(e.created_by) ?? ""]),
  ];
  return [
    { name: "Übersicht", widths: [22, 14, 14, 14, 14], bold: [1, 3, 5, overview.length + 2], head: 5, rows: [...overview, [], ["Zusammen", sum("strafe"), sum("beitrag"), sum("zahlung"), { eur: all }]] },
    { name: "Kassenbuch", widths: [12, 12, 14, 32, 9, 13, 13, 24, 17], bold: [1], head: 1, rows: book },
  ];
}
