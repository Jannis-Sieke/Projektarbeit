import type { Call } from "./api.ts";
import { today } from "../shared/logic.ts";
import type { Entry, State } from "../shared/types.ts";

// Erfundene Daten für den Entwurf. Ein fester Startwert hält sie bei jedem Laden gleich.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function build(): State {
  const names = ["Andrea", "Bernd", "Claudia", "Dieter", "Frank", "Heike", "Jörg", "Kalle", "Moni", "Uwe"];
  const luck = [0.7, 1.7, 0.5, 1.1, 1, 0.8, 1.3, 2, 0.6, 0.9];
  const members: State["members"] = names.map((name, i) => ({
    id: `m${i}`, name, role: i === 0 ? "admin" : i === 4 ? "pflege" : "mitglied", active: 1, joined: i === 8 ? "2026-02-01" : "2019-05-01",
  }));
  const penalties: State["penalties"] = ([["Pudel", 50, 3], ["Klingel", 50, 1], ["Zu spät", 200, 0.3], ["Handy am Tisch", 100, 0.5], ["Falsche Bahn", 100, 0.25], ["Unentschuldigt gefehlt", 500, 0]] as const)
    .map(([name, cents], i) => ({ id: `p${i}`, name, cents, active: 1 }));
  const weights = [3, 1, 0.3, 0.5, 0.25, 0];
  const s: State = { me: "m0", club: { name: "Gut Holz 09", dues_cents: 1000 }, members, penalties, events: [], rsvps: [], entries: [] };
  let n = 0;
  const add = (e: Partial<Entry> & Pick<Entry, "kind" | "label" | "cents" | "date">) =>
    s.entries.push({ id: `e${n++}`, member_id: null, event_id: null, penalty_id: null, qty: 1, created_by: "m4", ...e });
  const day = (offset: number) => { const d = new Date(`${today()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d; };
  const friday = (() => { let o = -7; while (day(o).getUTCDay() !== 5) o++; return o; })();
  add({ kind: "einnahme", label: "Startbestand", cents: 41250, date: day(friday - 28 * 14).toISOString().slice(0, 10) });
  for (let k = -13; k <= 3; k++) {
    const date = day(friday + 28 * k).toISOString().slice(0, 10), id = `t${k + 13}`;
    s.events.push({ id, title: "Kegelabend", kind: "kegeln", starts_at: `${date}T19:30`, place: "Gasthof zur Linde", note: "", cancelled: 0 });
    members.forEach((m, i) => {
      if (m.joined > date) return;
      if (k > 0) { if (k === 1 && i !== 0 && rnd() < 0.7) s.rsvps.push({ event_id: id, member_id: m.id, status: rnd() < 0.8 ? "ja" : "nein" }); return; }
      const here = rnd() < 0.72 + 0.03 * (i % 8);
      s.rsvps.push({ event_id: id, member_id: m.id, status: here ? "ja" : "nein" });
      let owed = 1000;
      add({ kind: "beitrag", label: "Monatsbeitrag", cents: 1000, date, member_id: m.id });
      penalties.forEach((p, j) => {
        const qty = here ? Math.round(rnd() * 2 * weights[j]! * luck[i]!) : j === 5 && rnd() < 0.3 ? 1 : 0;
        if (qty) { add({ kind: "strafe", label: p.name, qty, cents: qty * p.cents, date, member_id: m.id, event_id: id, penalty_id: p.id }); owed += qty * p.cents; }
      });
      if (k < 0 && (k < -2 || rnd() < 0.6)) add({ kind: "zahlung", label: "Zahlung", cents: owed, date, member_id: m.id });
    });
    if (k <= 0) add({ kind: "ausgabe", label: "Bahnmiete", cents: 6000, date });
    if (k === -5) add({ kind: "ausgabe", label: "Anzahlung Kegeltour", cents: 60000, date });
  }
  s.events.push({ id: "tour", title: "Kegeltour", kind: "tour", starts_at: `${day(friday + 70).toISOString().slice(0, 10)}T08:15`, place: "Treffpunkt Bahnhof", note: "Zwei Nächte. Die Anzahlung ist schon aus der Kasse bezahlt.", cancelled: 0 });
  s.entries.reverse();
  return s;
}

const s = build();
const voided = new Map<string, Entry>();
function put<T extends { id: string }>(list: T[], item: T) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) list.push(item); else list[i] = item;
}

export const call: Call = async (method, path, body: any) => {
  const [what, id = "", action] = path.split("/");
  if (what === "demo") s.me = body.me;
  else if (method === "POST" && what === "entries") s.entries.unshift(...body.entries.map((e: Entry) => ({ ...e, created_by: s.me })));
  else if (what === "entries") {
    const e = s.entries.find((x) => x.id === id);
    if (body.voided && e) { voided.set(id, e); s.entries = s.entries.filter((x) => x !== e); }
    else if (voided.has(id)) { s.entries.push(voided.get(id)!); voided.delete(id); }
    s.entries.sort((a, b) => b.date.localeCompare(a.date));
  } else if (what === "rsvps") {
    s.rsvps = [...s.rsvps.filter((r) => r.event_id !== id || r.member_id !== body.member_id), { event_id: id, ...body }];
  } else if (action === "code") return { code: "DEMO-CODE-2345" };
  else if (what === "members" || what === "penalties" || what === "events") put(s[what] as { id: string }[], { id, ...body });
  else if (what === "club") s.club = body;
  s.events.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return structuredClone(s);
};
