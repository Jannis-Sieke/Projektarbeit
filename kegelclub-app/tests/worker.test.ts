import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { getPlatformProxy } from "wrangler";
import type { State } from "../shared/types.ts";
import worker, { type Env } from "../worker/index.ts";

// Läuft gegen eine echte lokale D1-Datenbank im Arbeitsspeicher.
let env: Env;
let dispose: () => Promise<void>;
beforeAll(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  env = { DB: proxy.env.DB, SETUP_KEY: "geheim" };
  dispose = proxy.dispose;
  const sql = readFileSync("migrations/0001_start.sql", "utf8").replace(/^--.*$/gm, "");
  await env.DB.batch(sql.split(";").filter((s) => s.trim()).map((s) => env.DB.prepare(s)));
});
afterAll(() => dispose());

async function call(cookie: string, method: string, path: string, body?: unknown) {
  const res = await worker.fetch(new Request(`https://club.test/api/${path}`, {
    method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }), env);
  return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "", data: (await res.json()) as any };
}
const state = async (c: string) => (await call(c, "GET", "state")).data as State;
const member = (name: string, role: string, active = 1) => ({ name, role, active, joined: "2026-01-01" });
const fine = (id: string, x = {}) => ({ id, kind: "strafe", member_id: "bernd", event_id: null, penalty_id: null, label: "Pudel", qty: 1, cents: 50, date: "2026-03-01", ...x });
let admin = "", writer = "", bernd = "";

test("Einrichtung nur mit Schlüssel und nur einmal", async () => {
  expect((await call("", "GET", "state")).data.setup).toBe(true);
  expect((await call("", "POST", "setup", { key: "falsch", club: "C", name: "Anna" })).status).toBe(403);
  const ok = await call("", "POST", "setup", { key: "geheim", club: "Gut Holz", name: "Anna" });
  expect(ok.status).toBe(200);
  admin = ok.cookie;
  expect((await call("", "POST", "setup", { key: "geheim", club: "X", name: "Eva" })).status).toBe(409);
  expect((await state(admin)).club.name).toBe("Gut Holz");
});

test("Einladungscode meldet an, neuer Code sperrt alte Geräte", async () => {
  await call(admin, "PUT", "members/bernd", member("Bernd", "mitglied"));
  await call(admin, "PUT", "members/kasse", member("Kasse", "pflege"));
  const { code } = (await call(admin, "POST", "members/bernd/code", {})).data;
  const first = (await call("", "POST", "login", { code: code.toLowerCase().replaceAll("-", " ") })).cookie;
  expect((await call(first, "GET", "state")).status).toBe(200);
  const next = (await call(admin, "POST", "members/bernd/code", {})).data.code;
  expect((await call(first, "GET", "state")).status).toBe(401);
  expect((await call("", "POST", "login", { code })).status).toBe(403);
  bernd = (await call("", "POST", "login", { code: next })).cookie;
  writer = (await call("", "POST", "login", { code: (await call(admin, "POST", "members/kasse/code", {})).data.code })).cookie;
});

test("Mitglieder lesen nur, Pflege bucht, Admin verwaltet", async () => {
  expect((await call(bernd, "POST", "entries", { entries: [fine("x")] })).status).toBe(403);
  expect((await call(bernd, "PUT", "entries/x", { voided: true })).status).toBe(403);
  expect((await call(bernd, "PUT", "penalties/p", { name: "P", cents: 5, active: 1 })).status).toBe(403);
  expect((await call(writer, "PUT", "members/bernd", member("Bernd", "admin"))).status).toBe(403);
  expect((await call(writer, "POST", "members/bernd/code", {})).status).toBe(403);
  expect((await call(writer, "PUT", "club", { name: "X", dues_cents: 1 })).status).toBe(403);
  expect(JSON.stringify(await state(bernd))).not.toContain("hash");
});

test("Erneutes Senden bucht nicht doppelt, Storno lässt sich zurücknehmen", async () => {
  const entries = [fine("e1"), fine("e2", { kind: "zahlung", cents: 20 })];
  for (let i = 0; i < 2; i++) expect((await call(writer, "POST", "entries", { entries })).status).toBe(200);
  expect((await state(bernd)).entries).toHaveLength(2);
  await call(writer, "PUT", "entries/e1", { voided: true });
  expect((await state(bernd)).entries.map((e) => e.id)).toEqual(["e2"]);
  await call(writer, "PUT", "entries/e1", { voided: false });
  expect((await state(bernd)).entries).toHaveLength(2);
});

test("Fehlerhafte Buchungen speichern nichts, auch nicht teilweise", async () => {
  const bad = [{ cents: -5 }, { cents: 1.5 }, { date: "2026-02-31" }, { member_id: null }, { kind: "ausgabe" }, { member_id: "unbekannt" }];
  for (const x of bad) {
    const r = await call(writer, "POST", "entries", { entries: [fine("ok"), fine("bad", x)] });
    expect(r.status, JSON.stringify(x)).toBe(400);
  }
  expect((await state(bernd)).entries).toHaveLength(2);
});

test("Zusagen: nur für sich selbst und nicht nachträglich", async () => {
  const ev = { title: "Kegeln", kind: "kegeln", place: "", note: "", cancelled: 0 };
  await call(writer, "PUT", "events/alt", { ...ev, starts_at: "2020-01-01T19:00" });
  await call(writer, "PUT", "events/neu", { ...ev, starts_at: "2099-01-01T19:00" });
  expect((await call(bernd, "PUT", "rsvps/neu", { member_id: "bernd", status: "ja" })).status).toBe(200);
  expect((await call(bernd, "PUT", "rsvps/neu", { member_id: "kasse", status: "ja" })).status).toBe(403);
  expect((await call(bernd, "PUT", "rsvps/alt", { member_id: "bernd", status: "ja" })).status).toBe(403);
  expect((await call(writer, "PUT", "rsvps/alt", { member_id: "bernd", status: "ja" })).status).toBe(200);
});

test("Admin kann sich nicht aussperren, Ehemalige verlieren den Zugang", async () => {
  const me = (await state(admin)).me;
  expect((await call(admin, "PUT", `members/${me}`, member("Anna", "mitglied"))).status).toBe(400);
  await call(admin, "PUT", "members/bernd", member("Bernd", "mitglied", 0));
  expect((await call(bernd, "GET", "state")).status).toBe(401);
});
