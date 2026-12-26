import { expect, test } from "vitest";
import { clubSheets } from "../shared/export.ts";
import { workbook } from "../shared/xlsx.ts";

const e = (id: string, kind: string, member_id: string | null, cents: number, label = "Text") => ({ id, kind, member_id, cents, label, qty: 1, date: "2026-03-01", event_id: "t", penalty_id: null, cause_id: null, group_id: null, created_by: "a" });
const s = { club: { name: "Test & Co" }, members: [{ id: "a", name: "Änne", active: 1 }, { id: "b", name: "Bernd", active: 0 }, { id: "c", name: "Carl", active: 0 }], events: [{ id: "t", title: "Kegelabend", starts_at: "2026-03-01T16:00" }],
  entries: [e("1", "strafe", "a", 1250, "=1+1 <b>"), e("2", "beitrag", "a", 1000), e("3", "zahlung", "a", 500), e("4", "ausgabe", null, 200), e("5", "einnahme", null, 1000), e("6", "strafe", "b", 50)] } as unknown as Parameters<typeof clubSheets>[0];

test("Excel: Summen stimmen, Ehemalige nur mit offenem Betrag", () => {
  const [overview, book] = clubSheets(s) as [ReturnType<typeof clubSheets>[0], ReturnType<typeof clubSheets>[0]];
  expect(overview.rows[2]).toEqual(["In der Kasse", { eur: 1300 }]);
  expect(overview.rows.slice(5)).toEqual([["Änne", { eur: 1250 }, { eur: 1000 }, { eur: 500 }, { eur: 1750 }], ["Bernd", { eur: 50 }, { eur: 0 }, { eur: 0 }, { eur: 50 }], [], ["Zusammen", { eur: 1300 }, { eur: 1000 }, { eur: 500 }, { eur: 1800 }]]);
  expect(book.rows.slice(1).map((r) => r[6])).toEqual([null, null, { eur: 500 }, { eur: -200 }, { eur: 1000 }, null]);
});

test("Excel: gültiges ZIP, Text bleibt Text", () => {
  const file = workbook(clubSheets(s)), text = new TextDecoder().decode(file);
  expect([...file.slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
  expect(text).toContain("=1+1 &lt;b&gt;");
  expect(text).not.toContain("<f>");
});
