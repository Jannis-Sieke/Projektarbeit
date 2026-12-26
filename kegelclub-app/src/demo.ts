import { ApiError, type Call } from "./api.ts";
import { balances, fineEntries, paypalName, rightsByName, settle, today, type NewEntry } from "../shared/logic.ts";
import type { Entry, Member, Penalty, State, Status } from "../shared/types.ts";

interface ClubFile { paypal?: string; events?: { starts_at: string }[]; name: string; info: string; dues_cents: number; statuses: Status[]; penalties: Penalty[]; members: (Omit<Member, "photo" | "claimed"> & { owner?: boolean })[] }

// Ohne lokale Clubdatei zeigt der Entwurf erfundene Personen.
const sample: ClubFile = {
  name: "Gut Holz 09", dues_cents: 1000, info: "Beginn: jeden vierten Samstag um 16 Uhr",
  statuses: [{ id: "vorstand", name: "Vorstand", color: 2, fines: 0, cash: 0, meals: 0 }, { id: "schrift", name: "Schriftführer", color: 6, fines: 1, cash: 0, meals: 0 }, { id: "mitglied", name: "Mitglied", color: 5, fines: 0, cash: 0, meals: 0 }],
  penalties: ([["Gossenball", 50, "einer"], ["Klingeln", 100, "einer"], ["Zu spät", 200, "einer"], ["Kranzwurf", 500, "andere"], ["Unentschuldigtes Fehlen", 2000, "einer"]] as const)
    .map(([name, cents, scope], i) => ({ id: `p${i}`, name, cents, scope, active: 1, slip: 0 })),
  members: ["Andrea", "Bernd", "Claudia", "Dieter", "Frank", "Heike", "Jörg", "Kalle"].map((name, i) => ({
    id: `m${i}`, name, real_name: "", role: i ? "mitglied" : "admin", active: 1, joined: "2024-01-01", status_ids: [["vorstand", "schrift"][i] ?? "mitglied"], slip: 0, birthday: i % 3 ? "" : `198${i}-0${i + 1}-14`, email: "", owner: !i })),
};
const files = import.meta.glob<ClubFile>("../club.local.json", { eager: true, import: "default" });
const club = Object.values(files)[0] ?? sample;

// Ein fester Startwert hält die erfundenen Beträge bei jedem Laden gleich.
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const owner = club.members.find((m) => m.owner)!.id;

function build(): State {
  const members = club.members.map(({ owner: _, ...m }) => ({ ...m, birthday: m.birthday ?? "", email: "", photo: "", claimed: 1, active: 1 })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const penalties = club.penalties.map((p) => ({ ...p, active: 1 }));
  const s: State = { me: "", dev: "neu", club: { name: club.name, dues_cents: club.dues_cents, owner_id: owner, info: club.info, paypal: club.paypal ?? "Beispiel", join: 0 }, statuses: club.statuses.map((x) => ({ ...x, ...rightsByName(x.name) })), members, penalties, events: [], rsvps: [], meals: [], entries: [], payments: [] };
  let n = 0;
  const luck = members.map(() => 0.5 + rnd() * 1.3);
  const book = (list: NewEntry[]) => s.entries.push(...list.map((e) => ({ ...e, id: `e${n++}`, created_by: owner })));
  const add = (e: Partial<Entry> & Pick<Entry, "kind" | "label" | "cents" | "date">) =>
    book([{ id: "", member_id: null, event_id: null, penalty_id: null, qty: 1, cause_id: null, group_id: null, ...e }]);
  const day = (offset: number) => { const d = new Date(`${today()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d; };
  const at = (offset: number) => day(offset).toISOString().slice(0, 10);
  // Letzter Kegelabend vor heute, im Vier-Wochen-Takt der Clubdaten.
  const dates = (club.events ?? []).map((e) => e.starts_at.slice(0, 10));
  const saturday = (() => { let o = -1; while (dates[0] ? (Date.parse(dates[0]) - Date.parse(at(o))) % (28 * 864e5) : day(o).getUTCDay() !== 6) o--; return o; })();
  const ahead = dates.filter((d) => d > at(saturday)).length || 3;
  // Seltene Strafen kommen höchstens einmal je Abend vor.
  const pick = (mean: number) => (mean < 0.4 ? Number(rnd() < mean) : Math.round(rnd() * 2 * mean));
  // Wie oft eine Strafe im Mittel je Person und Abend vorkommt.
  const rate = (p: Penalty) => (/^Gossen?ball/.test(p.name) ? 3 : /^(0 Kegel|Klingeln)/.test(p.name) ? 0.8 : p.cents <= 200 ? 0.06 : p.cents <= 500 ? 0.02 : 0);
  add({ kind: "einnahme", label: "Startbestand", cents: 64000, date: at(saturday - 28 * 14) });
  for (let k = -13; k <= ahead; k++) {
    const date = at(saturday + 28 * k), id = `t${k + 13}`;
    const event = { id, title: "Kegelabend", kind: "kegeln" as const, starts_at: `${date}T16:00`, place: "", note: "", cancelled: 0 };
    s.events.push(event);
    if (k > 0) {
      if (k === 1) for (const m of members) if (m.id !== owner && rnd() < 0.7) s.rsvps.push({ event_id: id, member_id: m.id, status: rnd() < 0.8 ? "ja" : "nein" });
      continue;
    }
    const here = members.filter(() => rnd() < 0.82).map((m) => m.id);
    for (const m of members) s.rsvps.push({ event_id: id, member_id: m.id, status: here.includes(m.id) ? "ja" : "nein" });
    here.forEach((m) => {
      const count = Object.fromEntries(penalties.filter((p) => p.scope === "einer").map((p) => [p.id, pick(rate(p) * luck[members.findIndex((x) => x.id === m)]!)]));
      book(fineEntries({ who: [m], present: here, penalties, count, royal: false, eventId: id, date, batch: "" }));
    });
    for (const p of penalties) if (p.scope !== "einer" && rnd() < 0.35)
      book(fineEntries({ who: [here[Math.floor(rnd() * here.length)]!], present: here, penalties, count: { [p.id]: 1 }, royal: false, eventId: id, date, batch: `w${k}${p.id}` }));
    add({ kind: "ausgabe", label: "Bahnmiete", cents: 6000, date });
    // Der letzte Abend bleibt offen, damit sich das Abrechnen ausprobieren lässt.
    if (k === 0) continue;
    const absent = Object.fromEntries(members.filter((m) => !here.includes(m.id)).map((m) => [m.id, "entschuldigt" as const]));
    book(settle({ entries: s.entries, present: here, absent, dues: club.dues_cents, event, batch: "" }).entries);
    for (const m of members) if (k < -1 || rnd() < 0.55) {
      const cents = s.entries.reduce((x, e) => (e.member_id === m.id ? x + (e.kind === "zahlung" ? -e.cents : e.cents) : x), 0);
      if (cents > 0) add({ kind: "zahlung", label: "Zahlung", cents, date: at(saturday + 28 * k + 7), member_id: m.id });
    }
    if (k === -6) add({ kind: "ausgabe", label: "Kegeltour", cents: 210000, date: at(saturday + 28 * k + 14) });
  }
  const dishes = ["Schnitzel mit Pommes", "Currywurst", "Salat mit Hähnchen", "Jägerschnitzel mit Kroketten", "Flammkuchen"];
  const evening = (id: string, from: Member[]) => from.forEach((m, i) => s.meals.push({ event_id: id, member_id: m.id, dish: dishes[i % dishes.length]! }));
  evening("t14", members.filter((m) => m.id !== owner && s.rsvps.some((r) => r.event_id === "t14" && r.member_id === m.id && r.status === "ja")).slice(0, 5));
  evening("t13", members);
  const owed = balances(s.entries), someone = members.filter((m) => m.id !== owner && (owed.get(m.id) ?? 0) > 0);
  s.payments = someone.slice(0, 2).map((m, i) => ({ id: `z${i}`, member_id: m.id, cents: i ? Math.max(50, owed.get(m.id)! - 500) : owed.get(m.id)!, date: at(-1 - i), note: "", state: "offen", reason: "", checked_by: null }));
  s.entries.reverse().sort((a, b) => b.date.localeCompare(a.date));
  return s;
}

const s = build();
const voided = new Map<string, Entry>();
let key = "";
function put<T extends { id: string }>(list: T[], item: Partial<T> & { id: string }) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) list.push(item as T); else list[i] = { ...list[i]!, ...item };
}

export const call: Call = async (method, path, body: any) => {
  const [what, id = "", action] = path.split("/");
  if (what === "leave") { s.me = ""; return {}; }
  if (what === "login") return { choose: s.members.filter((m) => m.active).map(({ id, name }) => ({ id, name })) };
  if (what === "join") { const m = s.members.find((x) => x.id === body.member_id)!; s.me = m.id; m.claimed = 1; return {}; }
  if (!s.me) throw new ApiError(401, "Bitte anmelden.");
  if (what === "photo" && body) put(s.members, { id, photo: body.data });
  else if (what === "profile") put(s.members, { id: s.me, ...body });
  else if (what === "joincode") { s.club.join = body.off ? 0 : 1; return { code: body.off ? "" : "DEMO-CLUB-2345" }; }
  else if (what === "payments") {
    const p = s.payments.find((x) => x.id === id);
    if (method === "POST") s.payments = [{ ...body, member_id: s.me, date: today(), state: "offen", reason: "", checked_by: null }, ...s.payments];
    else if (method === "DELETE") s.payments = s.payments.filter((x) => x !== p);
    else if (p) {
      put(s.payments, { id, state: body.ok ? "bestaetigt" : "abgelehnt", reason: body.reason, checked_by: s.me });
      if (body.ok) s.entries = [{ id: `z-${id}`, kind: "zahlung" as const, member_id: p.member_id, event_id: null, penalty_id: null, label: "Zahlung", qty: 1, cents: p.cents, date: p.date, cause_id: null, group_id: null, created_by: s.me }, ...s.entries].sort((a, b) => b.date.localeCompare(a.date));
    }
  }
  else if (action === "release") put(s.members, { id, claimed: 0 });
  else if (method === "POST" && what === "entries") s.entries.unshift(...body.entries.map((e: Entry) => ({ ...e, created_by: s.me })));
  else if (what === "entries") {
    const e = s.entries.find((x) => x.id === id);
    if (body.voided && e) { voided.set(id, e); s.entries = s.entries.filter((x) => x !== e); }
    else if (voided.has(id)) { s.entries.push(voided.get(id)!); voided.delete(id); }
  } else if (what === "rsvps") {
    s.rsvps = [...s.rsvps.filter((r) => r.event_id !== id || r.member_id !== body.member_id), { event_id: id, ...body }];
  } else if (what === "meals") {
    s.meals = [...s.meals.filter((x) => x.event_id !== id || x.member_id !== s.me), ...(body.dish ? [{ event_id: id, member_id: s.me, dish: body.dish }] : [])];
  } else if (action === "code") return { code: "DEMO-CODE-2345" };
  else if (what === "devsalt") return { salt: "entwurf" };
  else if (what === "devset") { key = body.key; s.dev = "offen"; }
  else if (what === "devopen") { if (body.key !== key) throw new Error("Das Passwort stimmt nicht."); s.dev = "offen"; }
  else if (what === "devclose") s.dev = "zu";
  else if (what === "roles") put(s.members, { id, ...body });
  else if (what === "import") throw new Error("Der Import geht erst in der echten App.");
  else if (method === "DELETE") { s.statuses = s.statuses.filter((x) => x.id !== id); s.members = s.members.map((m) => ({ ...m, status_ids: m.status_ids.filter((x) => x !== id) })); }
  else if (what === "members") put(s.members, { role: s.members.find((m) => m.id === id)?.role ?? "mitglied", status_ids: s.members.find((m) => m.id === id)?.status_ids ?? [], id, ...body });
  else if (what === "penalties" || what === "events" || what === "statuses") put(s[what] as { id: string }[], { id, ...body });
  else if (what === "paypal") s.club.paypal = body.paypal ? paypalName(body.paypal) ?? "" : "";
  else if (what === "club") s.club = { ...s.club, ...body };
  s.entries.sort((a, b) => b.date.localeCompare(a.date));
  s.events.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { ...structuredClone(s), dev: s.me === owner ? s.dev : null };
};
