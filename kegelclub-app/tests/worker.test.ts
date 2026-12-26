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
  const sql = ["0001_start", "0002_entwickler_status", "0003_buergerlicher_name", "0004_mehrere_status", "0005_strafenzettel", "0006_geburtstag_email", "0007_profile", "0008_strafen_nach_status", "0009_kassenwart", "0010_paypal", "0011_essen"].map((f) => readFileSync(`migrations/${f}.sql`, "utf8")).join("\n").replace(/^\s*--.*$/gm, "");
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
const member = (name: string, active = 1) => ({ name, real_name: `${name} Muster`, active, joined: "2026-01-01", slip: 0, birthday: "2000-02-03", email: `${name.toLowerCase()}@club.test` });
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
  await call(admin, "PUT", "members/bernd", member("Bernd"));
  await call(admin, "PUT", "members/kasse", member("Kasse"));
  expect((await call(admin, "PUT", "roles/kasse", { role: "pflege", status_ids: [] })).status).toBe(200);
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
  expect((await call(bernd, "PUT", "penalties/p", { name: "P", cents: 5, active: 1, scope: "einer", slip: 0 })).status).toBe(403);
  expect((await call(writer, "PUT", "members/bernd", member("Bernd"))).status).toBe(403);
  expect((await call(writer, "POST", "members/bernd/code", {})).status).toBe(403);
  expect((await call(writer, "PUT", "club", { name: "X", dues_cents: 1 })).status).toBe(403);
  expect(JSON.stringify(await state(bernd))).not.toContain("hash");
});

test("Erneutes Senden bucht nicht doppelt, Storno lässt sich zurücknehmen", async () => {
  const entries = [fine("e1"), fine("e2", { kind: "zahlung", cents: 20 })];
  for (let i = 0; i < 2; i++) expect((await call(admin, "POST", "entries", { entries })).status).toBe(200);
  expect((await state(bernd)).entries).toHaveLength(2);
  await call(admin, "PUT", "entries/e1", { voided: true });
  expect((await state(bernd)).entries.map((e) => e.id)).toEqual(["e2"]);
  await call(admin, "PUT", "entries/e1", { voided: false });
  expect((await state(bernd)).entries).toHaveLength(2);
});

test("Fehlerhafte Buchungen speichern nichts, auch nicht teilweise", async () => {
  const bad = [{ cents: -5 }, { cents: 1.5 }, { date: "2026-02-31" }, { member_id: null }, { kind: "ausgabe" }, { member_id: "unbekannt" }];
  for (const x of bad) {
    const r = await call(admin, "POST", "entries", { entries: [fine("ok"), fine("bad", x)] });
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

test("Entwicklerbereich: nur Besitzer, Passwort nur für PayPal, Sperre nach fünf Fehlversuchen", async () => {
  const key = "a".repeat(64), wrong = "b".repeat(64);
  const boss = { role: "admin", status_ids: ["kasse", "vorstand"] };
  expect((await state(admin)).dev).toBe("neu");
  expect((await state(writer)).dev).toBeNull();
  expect((await call(writer, "POST", "devset", { key })).status).toBe(403);
  // Ohne Passwort geht alles bis auf den PayPal-Empfänger.
  expect((await call(admin, "PUT", "statuses/vorstand", { name: "Vorstand", color: 1, fines: 0, cash: 0, meals: 0 })).status).toBe(200);
  expect((await call(admin, "PUT", "roles/kasse", boss)).status).toBe(400); // Status "kasse" fehlt noch, nichts wird gespeichert
  expect((await state(bernd)).members.find((m) => m.id === "kasse")).toMatchObject({ role: "pflege", status_ids: [] });
  await call(admin, "PUT", "statuses/kasse", { name: "Kassenwart", color: 7, fines: 0, cash: 0, meals: 0 });
  expect((await call(admin, "PUT", "roles/kasse", boss)).status).toBe(200);
  expect((await state(bernd)).members.find((m) => m.id === "kasse")).toMatchObject(boss);

  // Ein zweiter Admin kommt weder in den Bereich noch an das Konto des Besitzers.
  const me = (await state(admin)).me;
  expect((await call(writer, "PUT", "roles/bernd", boss)).status).toBe(403);
  expect((await call(writer, "PUT", "statuses/x", { name: "X", color: 1, fines: 1, cash: 0, meals: 0 })).status).toBe(403);
  expect((await call(writer, "POST", `members/${me}/code`, {})).status).toBe(403);
  expect((await call(writer, "PUT", `members/${me}`, member("Weg", 0))).status).toBe(403);
  expect((await call(writer, "POST", "devopen", { key })).status).toBe(403);
  expect((await call(writer, "PUT", "members/neu", { ...member("Neu"), role: "admin", status_ids: ["vorstand"] })).status).toBe(200);
  expect((await state(admin)).members.find((m) => m.id === "neu")).toMatchObject({ role: "mitglied", status_ids: [] });

  const paypal = async () => (await call(admin, "PUT", "paypal", { paypal: "" })).status;
  expect(await paypal()).toBe(403);
  expect((await call(admin, "POST", "devset", { key })).status).toBe(200);
  expect(await paypal()).toBe(200);
  await call(admin, "POST", "devclose", {});
  expect(await paypal()).toBe(403);
  expect((await call(writer, "PUT", "roles/bernd", boss)).status).toBe(403);
  expect((await call(writer, "DELETE", "statuses/vorstand", {})).status).toBe(403);
  expect((await call(writer, "POST", "import", { entries: [fine("fremd")] })).status).toBe(403);
  expect((await call(admin, "POST", "devset", { key: wrong })).status).toBe(403);
  expect((await call(admin, "POST", "devopen", { key })).status).toBe(200);
  await call(admin, "POST", "devclose", {});
  for (let i = 0; i < 5; i++) expect((await call(admin, "POST", "devopen", { key: wrong })).status).toBe(403);
  expect((await call(admin, "POST", "devopen", { key })).status).toBe(429);
  await env.DB.exec("UPDATE club SET dev_lock = 0");
  expect((await call(admin, "POST", "devopen", { key })).status).toBe(200);
  expect(JSON.stringify(await state(admin))).not.toMatch(/dev_hash|dev_salt/);
});

test("Import legt Clubdaten an, ist wiederholbar und lässt den Besitzer bestehen", async () => {
  const file = {
    name: "Importclub", paypal: "Importiert", dues_cents: 2000, info: "Beginn: 16 Uhr", events: [{ id: "k1", title: "Kegelabend", kind: "kegeln", starts_at: "2030-01-05T16:00" }], statuses: [{ id: "s1", name: "Architekt", color: 2 }],
    penalties: [{ id: "p1", name: "Kranz", cents: 500, scope: "andere", slip: 3 }],
    members: [{ id: "x1", name: "Ich", real_name: "Ich Selbst", role: "admin", status_ids: ["s1"], joined: "2024-10-01", slip: 2, owner: true }, { id: "x2", name: "Gerd", real_name: "Gerd Muster", role: "mitglied", status_ids: ["s1"], joined: "2024-10-01", slip: 1, birthday: "2001-05-06", email: "gerd@club.test" }],
  };
  for (let i = 0; i < 2; i++) expect((await call(admin, "POST", "import", file)).status).toBe(200);
  const s = await state(admin);
  expect(s.club).toMatchObject({ name: "Importclub", dues_cents: 2000, info: "Beginn: 16 Uhr", owner_id: s.me });
  expect(s.members.find((m) => m.id === s.me)).toMatchObject({ name: "Anna", real_name: "Ich Selbst", status_ids: ["s1"] });
  expect(s.events.filter((e) => e.id === "k1")).toEqual([{ id: "k1", title: "Kegelabend", kind: "kegeln", starts_at: "2030-01-05T16:00", place: "", note: "", cancelled: 0 }]);
  const { events: _, ...old } = file;
  expect((await call(admin, "POST", "import", old)).status).toBe(200);
  // Eine Datei darf auch nur Buchungen enthalten, zum Beispiel aus einer alten Tabelle.
  const booking = { kind: "strafe", event_id: "k1", label: "Alt", qty: 1, cents: 590, date: "2030-01-05" };
  const history = { entries: [{ ...booking, id: "h1", member_id: "owner" }, { ...booking, id: "h2", member_id: "x2" }] };
  for (let i = 0; i < 2; i++) expect((await call(admin, "POST", "import", history)).status).toBe(200);
  expect((await state(admin)).entries.filter((e) => e.label === "Alt").map((e) => e.member_id).sort()).toEqual([s.me, "x2"].sort());
  expect((await call(admin, "POST", "import", {})).status).toBe(400);
  expect((await state(admin)).club.name).toBe("Importclub");
  expect(s.members.find((m) => m.id === "x2")).toMatchObject({ birthday: "2001-05-06", email: "gerd@club.test" });
  expect(s.members.map((m) => m.id)).not.toContain("x1");
  expect((await call(writer, "POST", "import", file)).status).toBe(403);
  expect((await call(admin, "DELETE", "statuses/s1", {})).status).toBe(200);
  expect((await state(admin)).members.find((m) => m.id === s.me)!.status_ids).toEqual([]);
});

test("E-Mail-Adressen sehen nur Admins und das Mitglied selbst", async () => {
  const mails = async (c: string) => (await state(c)).members.filter((m) => m.email).map((m) => m.id);
  expect(await mails(admin)).toEqual(expect.arrayContaining(["bernd", "kasse", "x2"]));
  expect(await mails(bernd)).toEqual(["bernd"]);
  await env.DB.exec("UPDATE members SET role = 'pflege' WHERE id = 'kasse'");
  expect(await mails(writer)).toEqual(["kasse"]);
  for (const x of [{ email: "keine Adresse" }, { email: "a@b.de?bcc=c@d.de" }, { birthday: "2001-02-30" }])
    expect((await call(admin, "PUT", "members/bernd", { ...member("Bernd"), ...x })).status).toBe(400);
  expect((await call(admin, "PUT", "members/bernd", { ...member("Bernd"), birthday: "" })).status).toBe(200);
});

test("Club-Link: Profil einmal auswählen, danach ist es belegt", async () => {
  for (const [id, name] of [["dora", "Dora"], ["emil", "Emil"]]) await call(admin, "PUT", `members/${id}`, member(name!));
  expect((await call(bernd, "POST", "joincode", {})).status).toBe(403);
  const { code } = (await call(admin, "POST", "joincode", {})).data;
  const free = async () => ((await call("", "POST", "login", { code })).data.choose as { id: string }[]).map((m) => m.id);
  const list = await free();
  expect(list).toEqual(expect.arrayContaining(["dora", "emil"]));
  // Belegte Profile, der Besitzer und alle mit mehr Rechten stehen nicht zur Auswahl.
  const me = (await state(admin)).me;
  for (const id of ["bernd", "kasse", me]) {
    expect(list).not.toContain(id);
    expect((await call("", "POST", "join", { code, member_id: id })).status).toBe(409);
  }
  expect((await call("", "POST", "join", { code: "FALSCH", member_id: "dora" })).status).toBe(409);
  const both = await Promise.all([call("", "POST", "join", { code, member_id: "dora" }), call("", "POST", "join", { code, member_id: "dora" })]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const dora = both.find((r) => r.status === 200)!.cookie;
  expect((await state(dora)).me).toBe("dora");
  expect(await free()).not.toContain("dora");
  // Eigener Code für ein weiteres Gerät, aber nicht für andere.
  expect((await call(dora, "POST", "members/dora/code", {})).status).toBe(200);
  expect((await call(dora, "POST", "members/emil/code", {})).status).toBe(403);
  expect((await call(dora, "POST", "members/bernd/release", {})).status).toBe(403);
  expect((await call(dora, "POST", "leave", {})).status).toBe(200);
  expect((await call(dora, "GET", "state")).status).toBe(401);
  expect(await free()).toContain("dora");
  expect((await call(admin, "POST", "leave", {})).status).toBe(400);
  await call(admin, "POST", "joincode", { off: true });
  expect((await call("", "POST", "login", { code })).status).toBe(403);
  expect((await call("", "POST", "join", { code, member_id: "emil" })).status).toBe(409);
});

test("Profilbild und eigene Angaben", async () => {
  const data = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  expect((await call(bernd, "PUT", "photo/bernd", { data })).status).toBe(200);
  expect((await call(bernd, "PUT", "photo/kasse", { data })).status).toBe(403);
  for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", "<svg>", "/9j/" + "A".repeat(200_001)]) expect((await call(bernd, "PUT", "photo/bernd", { data: bad })).status).toBe(400);
  expect((await state(writer)).members.find((m) => m.id === "bernd")!.photo).not.toBe("");
  const get = (cookie: string) => worker.fetch(new Request("https://club.test/api/photo/bernd", { headers: { cookie } }), env);
  const img = await get(writer);
  expect([img.status, img.headers.get("content-type"), new Uint8Array(await img.arrayBuffer())[0]]).toEqual([200, "image/jpeg", 255]);
  expect((await get("")).status).toBe(401);
  expect((await call(admin, "PUT", "photo/bernd", { data: "" })).status).toBe(200);
  expect((await get(writer)).status).toBe(404);
  await call(bernd, "PUT", "profile", { birthday: "2001-01-02", email: "neu@club.test" });
  expect((await state(bernd)).members.find((m) => m.id === "bernd")).toMatchObject({ birthday: "2001-01-02", email: "neu@club.test", role: "mitglied" });
});

test("Strafen trägt nur ein, wer den passenden Status hat, und den vergibt nur der Besitzer", async () => {
  await env.DB.exec("UPDATE members SET role = 'admin' WHERE id = 'kasse'");
  await call(admin, "PUT", "members/frida", member("Frida"));
  const frida = (await call("", "POST", "login", { code: (await call(admin, "POST", "members/frida/code", {})).data.code })).cookie;
  const post = async (c: string, ...entries: unknown[]) => (await call(c, "POST", "entries", { entries })).status;
  const pay = (id: string) => fine(id, { kind: "ausgabe", member_id: null });
  // Auch ein Admin ohne den Status bucht keine Strafen, weder einzeln noch zwischen anderen Buchungen.
  expect([await post(writer, fine("s1")), await post(writer, pay("s2"), fine("s3")), await post(writer, pay("s4"))]).toEqual([403, 403, 200]);
  expect([await post(frida, fine("s1")), await post(admin, fine("s5"))]).toEqual([403, 200]);
  expect((await call(writer, "PUT", "entries/s5", { voided: true })).status).toBe(403);

  // Den Status bekommt man nur vom Besitzer, auch ohne Passwort.
  const give = { role: "mitglied", status_ids: ["schrift"] };
  for (const c of [frida, writer]) {
    expect((await call(c, "PUT", "statuses/schrift", { name: "Schriftführer", color: 6, fines: 1, cash: 0, meals: 0 })).status).toBe(403);
    expect((await call(c, "PUT", "roles/frida", give)).status).toBe(403);
  }
  expect((await call(admin, "PUT", "statuses/schrift", { name: "Schriftführer", color: 6, fines: 1, cash: 0, meals: 0 })).status).toBe(200);
  await call(admin, "POST", "devclose", {});
  expect((await call(admin, "PUT", "roles/frida", give)).status).toBe(200);

  expect([await post(frida, fine("s6")), await post(frida, pay("s7")), await post(frida, fine("s8"), pay("s9"))]).toEqual([200, 403, 403]);
  expect((await call(frida, "PUT", "entries/s5", { voided: true })).status).toBe(200);
  expect((await call(frida, "PUT", "entries/s4", { voided: true })).status).toBe(403);
  const ids = (await state(frida)).entries.map((e) => e.id);
  expect(["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"].filter((x) => ids.includes(x))).toEqual(["s4", "s6"]);
  // Der Kassenwart prüft Zahlungen, der Schriftführer nicht.
  expect(await post(frida, fine("z1", { kind: "zahlung" }))).toBe(403);
  // Niemand kommt über einen neuen Code oder den Club-Link an dieses Profil.
  expect((await call(writer, "POST", "members/frida/code", {})).status).toBe(403);
  expect((await call(frida, "POST", "leave", {})).status).toBe(400);
  await env.DB.exec("UPDATE members SET claimed = 0 WHERE id = 'frida'");
  const { code } = (await call(admin, "POST", "joincode", {})).data;
  expect((await call("", "POST", "join", { code, member_id: "frida" })).status).toBe(409);
  // Ohne den Status ist das Recht sofort weg.
  await call(admin, "PUT", "roles/frida", { role: "mitglied", status_ids: [] });
  expect(await post(frida, fine("s1"))).toBe(403);
});

test("Den PayPal-Empfänger ändert nur der Besitzer mit Passwort", async () => {
  const put = async (c: string, paypal: string) => (await call(c, "PUT", "paypal", { paypal })).status;
  expect((await state(bernd)).club.paypal).toBe("Importiert");
  await env.DB.exec("UPDATE members SET role = 'admin' WHERE id = 'kasse'");
  expect(await put(admin, "Fremd")).toBe(403);
  await call(admin, "POST", "devopen", { key: "a".repeat(64) });
  expect([await put(bernd, "Fremd"), await put(writer, "Fremd"), await put(admin, "https://boese.example/x"), await put(admin, "https://paypal.me/KegelClub1")]).toEqual([403, 403, 400, 200]);
  await call(admin, "POST", "import", { entries: [fine("pp1")], paypal: "Fremd" });
  await call(admin, "POST", "devclose", {});
  expect(await put(admin, "Fremd")).toBe(403);
  await call(admin, "PUT", "club", { name: "Test", dues_cents: 1000, info: "", paypal: "Fremd" });
  expect((await state(bernd)).club.paypal).toBe("KegelClub1");
  await call(admin, "POST", "devopen", { key: "a".repeat(64) });
});

test("Zahlung: Mitglied meldet, Kassenwart bestätigt genau einmal oder lehnt ab", async () => {
  await env.DB.exec("UPDATE members SET role = 'mitglied' WHERE id = 'kasse'");
  const status = { name: "Kassenwart", color: 3, fines: 0, cash: 1, meals: 0 };
  await call(admin, "PUT", "statuses/kw", status);
  // Ein Status mit Funktion geht nur an angemeldete Mitglieder.
  await call(admin, "PUT", "members/gast", member("Gast"));
  expect((await call(admin, "PUT", "roles/gast", { role: "mitglied", status_ids: ["kw"] })).status).toBe(400);
  expect((await call(admin, "PUT", "roles/kasse", { role: "mitglied", status_ids: ["kw"] })).status).toBe(200);
  const paid = async () => (await state(admin)).entries.filter((e) => e.kind === "zahlung" && e.id.startsWith("z-")).map((e) => [e.id, e.member_id, e.cents]);

  expect((await call(bernd, "POST", "payments", { id: "m1", cents: 1250, note: "bar" })).status).toBe(200);
  expect((await call(bernd, "POST", "payments", { id: "m1", cents: 1250, note: "bar" })).status).toBe(200);
  expect((await call(bernd, "POST", "payments", { id: "m2", cents: 5, note: "" })).status).toBe(409);
  expect((await call(bernd, "POST", "payments", { id: "m3", cents: 0, note: "" })).status).toBe(400);
  expect(await paid()).toEqual([]);
  expect((await call(bernd, "PUT", "payments/m1", { ok: true, reason: "" })).status).toBe(403);
  expect((await call(bernd, "POST", "entries", { entries: [fine("m9", { kind: "zahlung" })] })).status).toBe(403);
  const both = await Promise.all([1, 2].map(() => call(writer, "PUT", "payments/m1", { ok: true, reason: "" })));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await paid()).toEqual([["z-m1", "bernd", 1250]]);

  await call(bernd, "POST", "payments", { id: "m4", cents: 300, note: "" });
  expect((await call(writer, "PUT", "payments/m4", { ok: false, reason: "Nicht da" })).status).toBe(200);
  expect((await state(bernd)).payments.map((p) => [p.id, p.state, p.reason])).toEqual([["m4", "abgelehnt", "Nicht da"], ["m1", "bestaetigt", ""]]);
  await call(bernd, "POST", "payments", { id: "m5", cents: 300, note: "" });
  await call(writer, "DELETE", "payments/m5", {});
  expect((await state(writer)).payments.map((p) => p.id)).toEqual(["m5", "m4", "m1"]);
  await call(bernd, "DELETE", "payments/m5", {});
  expect((await call(writer, "PUT", "payments/m5", { ok: true, reason: "" })).status).toBe(409);
  expect(await paid()).toHaveLength(1);
  // Zahlungen, Einnahmen und Ausgaben ja, Strafen und Beiträge nein. Fremde Meldungen sieht sonst niemand.
  const post = async (e: unknown) => (await call(writer, "POST", "entries", { entries: [e] })).status;
  expect([await post(fine("k1", { kind: "zahlung" })), await post(fine("k2")), await post(fine("k3", { kind: "ausgabe", member_id: null })), await post(fine("k4", { kind: "einnahme", member_id: null })), await post(fine("k5", { kind: "beitrag" }))]).toEqual([200, 403, 200, 200, 403]);
  expect((await call(bernd, "PUT", "entries/k3", { voided: true })).status).toBe(403);
  expect((await call(writer, "PUT", "entries/k3", { voided: true })).status).toBe(200);
  expect((await state(admin)).entries.some((e) => e.id === "k3")).toBe(false);
  expect((await call(bernd, "POST", "entries", { entries: [fine("k6", { kind: "ausgabe", member_id: null })] })).status).toBe(403);
  await call(admin, "PUT", "roles/kasse", { role: "mitglied", status_ids: [] });
  expect((await state(writer)).payments).toEqual([]);
});

test("Essen: Jeder trägt nur das eigene Gericht ein, nur für kommende Termine", async () => {
  const event = { title: "Kegelabend", kind: "kegeln", place: "", note: "", cancelled: 0 };
  for (const [key, x] of [["e1", { starts_at: "2090-01-16T16:00" }], ["e2", { starts_at: "2020-01-16T16:00" }], ["e3", { starts_at: "2090-02-16T16:00", cancelled: 1 }]] as const)
    expect((await call(admin, "PUT", `events/${key}`, { ...event, ...x })).status).toBe(200);
  const put = async (c: string, key: string, body: object) => (await call(c, "PUT", `meals/${key}`, body)).status;
  const list = async () => (await state(writer)).meals.filter((x) => x.event_id === "e1").map((x) => [x.member_id, x.dish]).sort();
  expect([await put(bernd, "e1", { dish: " Schnitzel " }), await put(bernd, "e2", { dish: "x" }), await put(bernd, "e3", { dish: "x" }), await put(bernd, "fehlt", { dish: "x" }), await put(bernd, "e1", { dish: "x".repeat(81) }), await put("", "e1", { dish: "x" })]).toEqual([200, 403, 404, 404, 400, 401]);
  // Eine mitgeschickte fremde ID ändert nichts am Gericht der anderen, auch nicht beim Besitzer.
  await put(admin, "e1", { dish: "Salat", member_id: "bernd" });
  expect((await list()).map((x) => x[1]).sort()).toEqual(["Salat", "Schnitzel"]);
  await put(bernd, "e1", { dish: "Currywurst" });
  expect(await list()).toContainEqual(["bernd", "Currywurst"]);
  await put(bernd, "e1", { dish: "" });
  expect((await list()).map((x) => x[1])).toEqual(["Salat"]);
  expect((await call(bernd, "PUT", "rsvps/e1", { member_id: "bernd", status: "offen" })).status).toBe(400);
});

test("Admin kann sich nicht aussperren, Ehemalige verlieren den Zugang", async () => {
  const me = (await state(admin)).me;
  expect((await call(admin, "PUT", `members/${me}`, member("Anna", 0))).status).toBe(400);
  await call(admin, "PUT", "members/bernd", member("Bernd", 0));
  expect((await call(bernd, "GET", "state")).status).toBe(401);
});
