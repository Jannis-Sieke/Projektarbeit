import { expect, test } from "vitest";
import { attendance, balances, byMonth, cash, parseEuro, priciest, ranking } from "../shared/logic.ts";
import type { ClubEvent, Entry, Member } from "../shared/types.ts";

const e = (kind: Entry["kind"], member_id: string | null, cents: number, x: Partial<Entry> = {}): Entry =>
  ({ id: Math.random().toString(), kind, member_id, cents, qty: 1, label: "x", date: "2026-03-05", event_id: null, penalty_id: null, created_by: "a", ...x });
const m = (id: string, x: Partial<Member> = {}): Member => ({ id, name: id, role: "mitglied", active: 1, joined: "2020-01-01", ...x });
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
    { event_id: "2", member_id: "a", status: "ja" }, { event_id: "2", member_id: "neu", status: "ja" }]);
  expect(r.map((b) => [b.id, b.value])).toEqual([["neu", 100], ["a", 50]]);
});

test("Monate und teuerster Abend", () => {
  const fines = [e("strafe", "a", 100, { event_id: "1" }), e("strafe", "a", 300, { event_id: "2", date: "2025-03-01" })];
  expect(byMonth(fines, "2026")[2]).toBe(100);
  expect(priciest([ev("1", "2026-01-10"), ev("2", "2026-02-10")], fines)?.event.id).toBe("2");
  expect(priciest([], fines)).toBeNull();
});
