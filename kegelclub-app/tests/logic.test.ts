import { expect, test } from "vitest";
import { duel, recap, evening, mealDeadline, mealList, mealText, paypalLink, paypalName, attendance, balances, birthdays, byMonth, cash, cashHistory, fineEntries, parseEuro, priciest, ranking, settle, slipColumns, slipRows, specials } from "../shared/logic.ts";
import type { ClubEvent, Entry, Member, Penalty, State } from "../shared/types.ts";

const e = (kind: Entry["kind"], member_id: string | null, cents: number, x: Partial<Entry> = {}): Entry =>
  ({ id: Math.random().toString(), kind, member_id, cents, qty: 1, label: "x", date: "2026-03-05", event_id: null, penalty_id: null, created_by: "a", cause_id: null, group_id: null, ...x });
const m = (id: string, x: Partial<Member> = {}): Member => ({ id, name: id, real_name: "", role: "mitglied", active: 1, joined: "2020-01-01", status_ids: [], slip: 0, birthday: "", email: "", photo: "", claimed: 0, ...x });
const ev = (id: string, day: string): ClubEvent => ({ id, title: id, kind: "kegeln", starts_at: `${day}T19:00`, place: "", note: "", cancelled: 0 });


test("offene Beträge und Kassenstand sind getrennt", () => {
  const list = [e("einnahme", null, 10000), e("strafe", "a", 250), e("beitrag", "a", 1000), e("zahlung", "a", 1000), e("ausgabe", null, 3000), e("zahlung", "b", 500)];
  expect(balances(list)).toEqual(new Map([["a", 250], ["b", -500]]));
  expect(cash(list)).toBe(8500);
});

test("Eurobeträge lesen", () => {
  const cases: [string, number | null][] = [["12,50", 1250], ["12.5", 1250], ["1.234,50 €", 123450], ["1.000", 100000], ["0,29", 29], ["", null], ["-5", null], ["1,234", null], ["abc", null]];
  for (const [text, cents] of cases) expect(parseEuro(text), text).toBe(cents);
});

test("Rangliste zählt Anzahl oder Betrag und behält Ehemalige nur mit Werten", () => {
  const members = [m("a"), m("b"), m("alt", { active: 0 }), m("weg", { active: 0 })];
  const fines = [e("strafe", "a", 100, { penalty_id: "p", qty: 2 }), e("strafe", "b", 500), e("strafe", "alt", 50, { penalty_id: "p" })];
  expect(ranking(members, fines, "p").map((b) => [b.id, b.value])).toEqual([["a", 2], ["alt", 1], ["b", 0]]);
  expect(ranking(members, fines, "")[0]).toMatchObject({ id: "b", value: 500 });
});

test("Teilnahme zählt erst ab Eintritt", () => {
  const evs = [ev("1", "2026-01-10"), ev("2", "2026-02-10")];
  const r = attendance([m("a"), m("neu", { joined: "2026-02-01" })], evs, [
    { event_id: "1", member_id: "a", status: "nein" }, { event_id: "2", member_id: "a", status: "ja" }, { event_id: "2", member_id: "neu", status: "ja" }]);
  expect(r.map((b) => [b.id, b.value])).toEqual([["neu", 100], ["a", 50]]);
});

test("Monate und teuerster Abend", () => {
  const fines = [e("strafe", "a", 100, { event_id: "1" }), e("strafe", "a", 300, { event_id: "2", date: "2025-03-01" })];
  expect(byMonth(fines, "2026")[2]).toBe(100);
  expect(priciest([ev("1", "2026-01-10"), ev("2", "2026-02-10")], fines)?.event.id).toBe("2");
  expect(priciest([], fines)).toBeNull();
});

const pen = (id: string, cents: number, scope: Penalty["scope"] = "einer"): Penalty => ({ id, name: id, cents, active: 1, scope, slip: 0 });

test("Kranz zahlen die anderen, alle Neune zahlen alle, Königspartie doppelt", () => {
  const base = { who: ["a"], present: ["a", "b", "c"], penalties: [pen("gosse", 50), pen("kranz", 500, "andere"), pen("neun", 500, "alle")], eventId: "1", date: "2026-01-10", batch: "x" };
  const pays = (count: Record<string, number>, royal = false) => fineEntries({ ...base, count, royal }).map((x) => [x.member_id, x.cents]);
  expect(pays({ gosse: 3 })).toEqual([["a", 150]]);
  expect(pays({ kranz: 1 })).toEqual([["b", 500], ["c", 500]]);
  expect(pays({ neun: 1 })).toEqual([["a", 500], ["b", 500], ["c", 500]]);
  expect(pays({ gosse: 1 }, true)).toEqual([["a", 100]]);
  const both = fineEntries({ ...base, who: ["a", "b"], count: { kranz: 1, neun: 1 }, royal: false });
  expect(new Set(both.map((x) => x.id)).size).toBe(both.length);
  expect(specials([m("a"), m("b")], both.map((x) => ({ ...x, created_by: "a" }))).map((b) => [b.id, b.value])).toEqual([["a", 2], ["b", 2]]);
});

test("Abrechnung: Beitrag einmal im Monat, Durchschnitt der Anwesenden für Fehlende", () => {
  const event = ev("1", "2026-01-10");
  const fines = [e("strafe", "a", 300, { event_id: "1" }), e("strafe", "b", 200, { event_id: "1" }), e("strafe", "a", 999, { event_id: "2" })];
  const r = settle({ entries: [...fines, e("beitrag", "b", 2000, { date: "2026-01-01" }), e("beitrag", "a", 2000, { date: "2025-12-31" })], present: ["a", "b"], absent: { c: "entschuldigt", d: pen("fehlt", 2000), f: "befreit" }, dues: 2000, event, batch: "x" });
  expect(r.average).toBe(250);
  const by = (id: string) => r.entries.filter((x) => x.member_id === id).reduce((n, x) => n + x.cents, 0);
  expect(["a", "b", "c", "d", "f"].map(by)).toEqual([2000, 0, 2250, 4250, 2000]);
});

test("Zettel: feste Reihenfolge, sonst alle Einzelstrafen", () => {
  const p = (id: string, slip: number, x = {}) => ({ ...pen(id, 100), id, slip, ...x });
  expect(slipRows([p("a", 2), p("b", 0), p("c", 1), p("d", 3, { active: 0 })]).map((x) => x.id)).toEqual(["c", "a"]);
  expect(slipRows([p("a", 0), p("b", 0, { scope: "alle" })]).map((x) => x.id)).toEqual(["a"]);
  expect(slipColumns([m("a"), m("b", { slip: 2 }), m("c", { slip: 1 })]).map((x) => x.id)).toEqual(["c", "b", "a"]);
});

test("Kassenverlauf summiert nur echtes Geld", () => {
  const list = [e("ausgabe", null, 300, { date: "2026-02-01" }), e("einnahme", null, 1000, { date: "2026-01-01" }), e("strafe", "a", 50, { date: "2026-01-02" }), e("zahlung", "a", 50, { date: "2026-02-01" })];
  expect(cashHistory(list)).toEqual([{ date: "2026-01-01", value: 1000 }, { date: "2026-02-01", value: 750 }]);
});

test("Geburtstage: ab heute, dann nächstes Jahr, auch am 29. Februar", () => {
  const list = [m("a", { birthday: "2005-01-06" }), m("b", { birthday: "2004-12-25" }), m("c", { birthday: "2004-02-29" }), m("d"), m("e", { birthday: "2000-01-01", active: 0 })];
  expect(birthdays(list, "2026-12-25").map((x) => [x.member.id, x.date, x.age])).toEqual([["b", "2026-12-25", 22], ["a", "2027-01-06", 22], ["c", "2027-02-28", 23]]);
  expect(birthdays(list, "2028-02-01")[0]!.date).toBe("2028-02-29");
});

test("Gesamtstrafe je Abend zählt die einzelnen Strafen zusammen", () => {
  const e = (x: object) => ({ id: "", kind: "strafe", member_id: "a", event_id: "t1", penalty_id: null, label: "Pudel", qty: 1, cents: 50, date: "2026-01-01", cause_id: null, group_id: null, created_by: "a", ...x }) as Parameters<typeof evening>[0][number];
  expect(evening([e({ qty: 3, cents: 150 }), e({}), e({ label: "Kranz", cents: 500 }), e({ member_id: "b" }), e({ event_id: "t2" }), e({ kind: "beitrag" })], "t1")).toEqual([
    { id: "a", count: 5, total: 700, items: [{ label: "Kranz", qty: 1, cents: 500 }, { label: "Pudel", qty: 4, cents: 200 }] },
    { id: "b", count: 1, total: 50, items: [{ label: "Pudel", qty: 1, cents: 50 }] },
  ]);
});

test("PayPal-Link: nur echte Namen, Betrag mit Punkt und zwei Stellen", () => {
  expect(["paypal.me/KegelClub", "https://www.paypal.me/KegelClub/", "https://www.paypal.com/paypalme/KegelClub", " KegelClub "].map(paypalName)).toEqual(Array(4).fill("KegelClub"));
  expect(["", "a@b.de", "https://boese.example/KegelClub", "paypal.me/x/50", "paypal.me/x?y=1", "https://paypal.me.boese.example/x"].map(paypalName)).toEqual(Array(6).fill(null));
  expect([paypalLink("KegelClub", 1250), paypalLink("KegelClub", 5)]).toEqual(["https://paypal.me/KegelClub/12.50", "https://paypal.me/KegelClub/0.05"]);
});

test("Essensliste: ohne Abgesagte, Text zum Kopieren, Frist eine Woche vorher", () => {
  const m = (id: string, active = 1) => ({ id, name: id.toUpperCase(), active });
  const s = { club: { name: "Test" }, members: [m("a"), m("b"), m("c"), m("d", 0)], rsvps: [{ event_id: "t", member_id: "b", status: "nein" }],
    meals: ["a", "b", "d"].map((x) => ({ event_id: "t", member_id: x, dish: `Gericht ${x}` })) } as unknown as Parameters<typeof mealText>[0];
  const ev = { id: "t", starts_at: "2027-01-16T16:00" } as Parameters<typeof mealText>[1];
  const { dishes, open, out } = mealList(s, "t");
  expect([dishes.map((x) => x.m.id), open.map((x) => x.id), out.map((x) => x.id)]).toEqual([["a"], ["c"], ["b"]]);
  expect(mealText(s, ev)).toBe("Essen KC Test\nSamstag, 16. Januar, 16-19 Uhr\n\n1x Gericht a\n\nZusammen: 1 Gericht");
  const more = { ...s, members: ["a", "b", "c", "e"].map((x) => m(x)), rsvps: [], meals: [["a", "Currywurst"], ["b", "Schnitzel mit Pommes"], ["c", "schnitzel  mit pommes "], ["e", "Schnitzel"]].map(([member_id, dish]) => ({ event_id: "t", member_id, dish })) } as unknown as typeof s;
  expect(mealText(more, { ...ev, starts_at: "2027-01-16T18:30" }).split("\n")).toEqual(["Essen KC Test", "Samstag, 16. Januar, 18:30-21:30 Uhr", "", "2x Schnitzel mit Pommes", "1x Currywurst", "1x Schnitzel", "", "Zusammen: 4 Gerichte"]);
  expect(mealDeadline({ ...ev, starts_at: "2027-01-05T16:00" })).toBe("2026-12-29");
});

const night = (() => {
  const ev = (id: string, starts_at: string) => ({ id, starts_at, kind: "kegeln", title: "Kegelabend", cancelled: 0 });
  const f = (member_id: string, event_id: string, cents: number, x: object = {}) => ({ id: "", kind: "strafe", member_id, event_id, cents, qty: 1, label: "Gosse", penalty_id: "g", cause_id: null, group_id: null, date: event_id === "alt" ? "2026-01-01" : "2026-02-01", ...x });
  const m = (id: string) => ({ id, name: id.toUpperCase(), active: 1, joined: "2020-01-01" });
  const kranz = { label: "Kranz", penalty_id: "k", cause_id: "a", group_id: "w1" };
  return { members: ["a", "b", "c", "d"].map(m), penalties: [{ id: "g", name: "Gosse" }], events: [ev("alt", "2026-01-01T16:00"), ev("neu", "2026-02-01T16:00")], rsvps: ["a", "b"].map((id) => ({ event_id: "neu", member_id: id, status: "ja" })),
    entries: [f("a", "alt", 900, { label: "Summe", penalty_id: null }), f("a", "neu", 150, { qty: 3 }), f("b", "neu", 50), f("b", "neu", 200, kranz), f("c", "neu", 200, kranz), { ...f("c", "neu", 5000), kind: "zahlung" }] } as unknown as State;
})();

test("Rückblick: Summen, König bei Gleichstand, häufigste Strafe und Wurf", () => {
  expect(recap(night, "neu", "a")).toEqual({ total: 600, count: 6, payers: 3, average: 200, before: 900, kings: ["b"], top: 250,
    often: { label: "Gosse", qty: 4, most: 3, ids: ["a"] }, shot: { id: "a", label: "Kranz", cents: 400 }, mine: { total: 150, count: 3, place: 3 } });
  expect(recap(night, "neu", "d").mine).toBe(null);
  // Übernommene Summe ohne Einzelstrafen: Betrag ja, Anzahl und häufigste Strafe nein.
  expect(recap(night, "alt", "a")).toMatchObject({ total: 900, count: 0, before: null, often: null, shot: null, mine: { place: 1 } });
  const even = { ...night, entries: night.entries.filter((e) => e.group_id) };
  expect(recap(even, "neu", "b")).toMatchObject({ kings: ["b", "c"], mine: { place: 1 } });
});

test("Vergleich: beide Seiten, leere Zeilen fallen weg", () => {
  const rows = Object.fromEntries(duel(night, ["a", "b"], "2026").map((r) => [r.label, r.sides.map((x) => x.value)]));
  expect(rows).toEqual({ "Strafen gesamt": [1050, 250], "Schnitt je Abend mit Strafen": [525, 250], "Teuerster Abend": [900, 250], Teilnahme: [100, 100], "Häufigste Strafe": [3, 1], "Kranz und alle Neune": [1, 0] });
  expect(duel(night, ["a", "d"], "2025").map((r) => r.label)).toEqual(["Strafen gesamt"]);
});
