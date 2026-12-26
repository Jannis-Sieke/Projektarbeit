import type { D1Database } from "@cloudflare/workers-types";
import { canWrite, paypalName, rightsByName, today } from "../shared/logic.ts";
import type { Entry, Member, Role } from "../shared/types.ts";

export interface Env { DB: D1Database; SETUP_KEY?: string }

class Fail extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type Body = Record<string, unknown>;

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 Zeichen, ohne 0/O und 1/I
const SESSION_DAYS = 365;
const DEV_MINUTES = 30;
const SCOPES = ["einer", "andere", "alle"] as const;
const EVENT_KINDS = ["kegeln", "tour", "sonstiges"] as const;
const ROLES = ["admin", "pflege", "mitglied"] as const;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

async function sha(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const random = (length: number) =>
  [...crypto.getRandomValues(new Uint8Array(length))].map((b) => ALPHABET[b % 32]).join("");

// --- Prüfung der Eingaben ---
function str(b: Body, key: string, max = 80, optional = false): string {
  const v = b[key];
  if (typeof v !== "string" || v.length > max || (!optional && !v.trim())) throw new Fail(400, `Ungültige Angabe: ${key}`);
  return v.trim();
}
function int(b: Body, key: string, min: number, max: number): number {
  const v = b[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new Fail(400, `Ungültige Zahl: ${key}`);
  return v;
}
function oneOf<T extends string>(b: Body, key: string, list: readonly T[]): T {
  if (!list.includes(b[key] as T)) throw new Fail(400, `Ungültige Angabe: ${key}`);
  return b[key] as T;
}
/** Geburtstag und E-Mail dürfen leer bleiben. */
const born = (b: Body) => (b.birthday === "" ? "" : when(b, "birthday", false));
function mail(b: Body): string {
  const v = str(b, "email", 120, true);
  if (v && !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(v)) throw new Fail(400, "Die E-Mail-Adresse stimmt so nicht.");
  return v;
}
function when(b: Body, key: string, time: boolean): string {
  const v = str(b, key, 16);
  const ok = (time ? /^\d{4}-\d\d-\d\dT\d\d:\d\d$/ : /^\d{4}-\d\d-\d\d$/).test(v);
  const d = new Date(time ? `${v}:00Z` : `${v}T00:00:00Z`);
  if (!ok || isNaN(+d) || !d.toISOString().startsWith(v)) throw new Fail(400, `Ungültiges Datum: ${key}`);
  return v;
}
const id = (v: unknown): string => {
  if (typeof v !== "string" || !/^[\w-]{1,40}$/.test(v)) throw new Fail(400, "Ungültige ID");
  return v;
};
const idList = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 20) throw new Fail(400, "Ungültige Statusliste");
  return [...new Set(v.map(id))];
};
const optId = (v: unknown) => (v == null ? null : id(v));

/** Bedingung in SQL: Das Mitglied hat einen Status mit diesem Recht. */
const right = (member: string, which = "(t.fines = 1 OR t.cash = 1)") => `EXISTS (SELECT 1 FROM member_statuses x JOIN statuses t ON t.id = x.status_id WHERE x.member_id = ${member} AND ${which})`;

// --- Anmeldung ---
const cookieToken = (req: Request) => /(?:^|;\s*)kc=([A-Z0-9]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
const cookie = (req: Request, value: string, days: number) =>
  `kc=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;

/** Prüft eine Buchung vom Gerät oder aus einer Datei. */
function entryRow(e: Body): Omit<Entry, "created_by"> {
  const kind = oneOf(e, "kind", ["strafe", "beitrag", "zahlung", "einnahme", "ausgabe"] as const);
  const row: Omit<Entry, "created_by"> = {
    id: id(e.id), kind, label: str(e, "label"), qty: int(e, "qty", 1, 999), cents: int(e, "cents", 1, 10_000_000),
    date: when(e, "date", false), member_id: optId(e.member_id), event_id: optId(e.event_id), penalty_id: optId(e.penalty_id),
    cause_id: optId(e.cause_id), group_id: optId(e.group_id),
  };
  if ((kind === "einnahme" || kind === "ausgabe") !== (row.member_id === null)) throw new Fail(400, "Mitglied passt nicht zur Buchungsart");
  return row;
}
const addEntries = (db: D1Database, rows: Omit<Entry, "created_by">[], by: string) =>
  db.prepare(
    `INSERT INTO entries (id, kind, member_id, event_id, penalty_id, label, qty, cents, date, cause_id, group_id, created_by, created_at)
     SELECT value ->> 'id', value ->> 'kind', value ->> 'member_id', value ->> 'event_id', value ->> 'penalty_id',
            value ->> 'label', value ->> 'qty', value ->> 'cents', value ->> 'date', value ->> 'cause_id', value ->> 'group_id', ?2, ?3
     FROM json_each(?1) WHERE true ON CONFLICT (id) DO NOTHING`,
  ).bind(JSON.stringify(rows), by, new Date().toISOString());

async function startSession(req: Request, db: D1Database, memberId: string, first = false) {
  const token = random(40);
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now()),
    db.prepare("INSERT INTO sessions (token_hash, member_id, expires) VALUES (?, ?, ?)").bind(await sha(token), memberId, Date.now() + SESSION_DAYS * 864e5),
    db.prepare("UPDATE members SET claimed = 1 WHERE id = ?").bind(memberId),
  ]);
  return json({ ok: true, first }, 200, { "set-cookie": cookie(req, token, SESSION_DAYS) });
}

async function handle(req: Request, env: Env): Promise<Response> {
  const db = env.DB;
  const [, , what = "", rawId, action] = new URL(req.url).pathname.split("/");
  const route = `${req.method} ${what}${action ? `/${action}` : ""}`;
  let b: Body = {};
  if (req.method !== "GET") {
    // Ein Formular einer fremden Seite kann kein JSON senden, das schützt zusätzlich zu SameSite.
    if (!req.headers.get("content-type")?.startsWith("application/json")) throw new Fail(415, "JSON erwartet");
    const parsed: unknown = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Fail(400, "Ungültige Anfrage");
    b = parsed as Body;
  }

  if (route === "POST setup") {
    if (!env.SETUP_KEY || b.key !== env.SETUP_KEY) throw new Fail(403, "Der Einrichtungsschlüssel stimmt nicht.");
    const memberId = crypto.randomUUID();
    const clubName = str(b, "club"), name = str(b, "name");
    if (await db.prepare("SELECT 1 FROM club").first()) throw new Fail(409, "Der Club ist schon eingerichtet.");
    // Die feste ID 1 lässt bei zwei gleichzeitigen Versuchen den zweiten scheitern.
    await db.batch([
      db.prepare("INSERT INTO club (id, name, owner_id) VALUES (1, ?, ?)").bind(clubName, memberId),
      db.prepare("INSERT INTO members (id, name, role, joined) VALUES (?, ?, 'admin', ?)").bind(memberId, name, today()),
    ]);
    return startSession(req, db, memberId);
  }
  if (route === "POST login" || route === "POST join") {
    const code = str(b, "code", 40).toUpperCase().replace(/[^A-Z0-9]/g, ""), hash = await sha(code);
    // Mit dem Club-Code wählt man ein freies Profil. Wer mehr als ansehen darf, braucht seinen eigenen Code.
    const free = `active = 1 AND claimed = 0 AND role = 'mitglied' AND NOT ${right("members.id")} AND id <> (SELECT owner_id FROM club) AND EXISTS (SELECT 1 FROM club WHERE join_hash = ?)`;
    if (what === "join") {
      const r = await db.prepare(`UPDATE members SET claimed = 1 WHERE id = ? AND ${free}`).bind(id(b.member_id), hash).run();
      if (!r.meta.changes) throw new Fail(409, "Dieses Profil ist nicht mehr frei. Wähl ein anderes oder frag euren Admin.");
      return startSession(req, db, id(b.member_id), true);
    }
    const m = await db.prepare("SELECT id, claimed FROM members WHERE code_hash = ? AND active = 1").bind(hash).first<{ id: string; claimed: number }>();
    if (!m && (await db.prepare("SELECT 1 FROM club WHERE join_hash = ?").bind(hash).first()))
      return json({ choose: (await db.prepare(`SELECT id, name FROM members WHERE ${free} ORDER BY name COLLATE NOCASE`).bind(hash).all()).results });
    if (!m) throw new Fail(403, "Dieser Code ist nicht gültig. Frag euren Admin nach einem neuen.");
    return startSession(req, db, m.id, !m.claimed);
  }

  const token = cookieToken(req);
  const tokenHash = token ? await sha(token) : "";
  const me = token
    ? await db.prepare(
        `SELECT m.id, m.name, m.role, ${right("m.id", "t.fines = 1")} AS fines, ${right("m.id", "t.cash = 1")} AS cash, s.dev_until, (SELECT owner_id FROM club) AS owner_id FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ? AND s.expires > ? AND m.active = 1`,
      ).bind(tokenHash, Date.now()).first<Pick<Member, "id" | "name" | "role"> & { fines: number; cash: number; dev_until: number; owner_id: string }>()
    : null;
  if (!me) {
    const club = await db.prepare("SELECT 1 FROM club").first();
    return json({ error: "Bitte anmelden.", setup: !club }, 401);
  }
  const writer = () => { if (!canWrite(me.role)) throw new Fail(403, "Dafür fehlt dir die Berechtigung."); };
  const admin = () => { if (me.role !== "admin") throw new Fail(403, "Das kann nur ein Admin."); };

  const isOwner = me.id === me.owner_id;
  const mayFine = isOwner || !!me.fines, mayCash = isOwner || !!me.cash;
  const fining = () => { if (!mayFine) throw new Fail(403, "Strafen trägt nur der Schriftführer ein."); };
  const cashing = () => { if (!mayCash) throw new Fail(403, "Zahlungen prüft und bucht nur der Kassenwart."); };
  /** Jede Buchungsart hat ihre Zuständigen. */
  const booking = (kind?: string) => (kind === "strafe" ? fining() : kind === "zahlung" ? cashing() : mayCash && (kind === "einnahme" || kind === "ausgabe") ? undefined : writer());
  const owner = () => { if (!isOwner) throw new Fail(403, "Dieser Bereich gehört dem Entwickler."); };
  /** Das Passwort schützt nur den PayPal-Empfänger, auch wenn jemand das entsperrte Handy des Besitzers hat. */
  const dev = () => { owner(); if (me.dev_until < Date.now()) throw new Fail(403, "Gib zuerst dein Passwort ein."); };
  /** Den Besitzer, andere Admins, Schriftführer und Kassenwart darf nur der Besitzer ändern, sonst könnte man sich mit deren Code anmelden. */
  const guard = async (memberId: string) => {
    if (isOwner || memberId === me.id) return;
    const t = await db.prepare(`SELECT role, ${right("members.id")} AS power FROM members WHERE id = ?`).bind(memberId).first<{ role: Role; power: number }>();
    if (memberId === me.owner_id || t?.role === "admin" || t?.power) throw new Fail(403, "Dieses Mitglied kann nur der Entwickler ändern.");
  };

  switch (route) {
    case "POST logout":
      await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
      return json({ ok: true }, 200, { "set-cookie": cookie(req, "", 0) });

    case "GET state": {
      const r = await db.batch<any>([
        db.prepare("SELECT name, dues_cents, owner_id, info, paypal, join_hash IS NOT NULL AS \"join\", dev_hash IS NOT NULL AS has_dev FROM club"),
        db.prepare("SELECT id, name, real_name, role, active, joined, slip, birthday, email, photo, claimed, (SELECT json_group_array(status_id) FROM member_statuses WHERE member_id = members.id) AS status_ids FROM members ORDER BY name COLLATE NOCASE"),
        db.prepare("SELECT * FROM penalties ORDER BY rowid"),
        db.prepare("SELECT * FROM events ORDER BY starts_at"),
        db.prepare("SELECT * FROM rsvps"),
        db.prepare("SELECT * FROM meals"),
        db.prepare("SELECT id, kind, member_id, event_id, penalty_id, label, qty, cents, date, created_by, cause_id, group_id FROM entries WHERE voided_at IS NULL ORDER BY date DESC, created_at DESC, rowid DESC"),
        db.prepare("SELECT * FROM statuses ORDER BY rowid"),
        db.prepare("SELECT id, member_id, cents, date, note, state, reason, checked_by FROM payments WHERE (? = 1 OR member_id = ?) AND (state = 'offen' OR checked_at > ?) ORDER BY rowid DESC")
          .bind(Number(mayCash), me.id, new Date(Date.now() - 60 * 864e5).toISOString()),
      ]);
      const [club, members, penalties, events, rsvps, meals, entries, statuses, payments] = r.map((x) => x.results);
      for (const m of members!) {
        m.status_ids = JSON.parse(m.status_ids);
        if (me.role !== "admin" && m.id !== me.id) m.email = "";
      }
      const { has_dev, ...info } = club![0];
      const devState = !isOwner ? null : !has_dev ? "neu" : me.dev_until < Date.now() ? "zu" : "offen";
      return json({ me: me.id, dev: devState, statuses, club: info, members, penalties, events, rsvps, meals, entries, payments });
    }

    // --- Eigenes Profil ---
    case "GET photo": {
      const r = await db.prepare("SELECT data FROM photos WHERE member_id = ?").bind(id(rawId)).first<{ data: string }>();
      if (!r) throw new Fail(404, "Kein Bild");
      // Die Adresse enthält die Version, deshalb darf das Gerät das Bild behalten.
      return new Response(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)), {
        headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable" },
      });
    }
    case "PUT photo": {
      const memberId = id(rawId), data = str(b, "data", 200_000, true).replace(/^data:image\/jpeg;base64,/, "");
      if (memberId !== me.id) { admin(); await guard(memberId); }
      // "/9j/" ist der Anfang jeder JPEG-Datei in Base64.
      if (data && !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Fail(400, "Das ist kein passendes Bild.");
      await db.batch([
        data ? db.prepare("INSERT INTO photos VALUES (?, ?) ON CONFLICT (member_id) DO UPDATE SET data = excluded.data").bind(memberId, data)
          : db.prepare("DELETE FROM photos WHERE member_id = ?").bind(memberId),
        db.prepare("UPDATE members SET photo = ? WHERE id = ?").bind(data ? random(8) : "", memberId),
      ]);
      return json({ ok: true });
    }
    case "PUT profile":
      await db.prepare("UPDATE members SET birthday = ?, email = ? WHERE id = ?").bind(born(b), mail(b), me.id).run();
      return json({ ok: true });
    case "POST leave": case "POST members/release": {
      // Gibt ein Profil wieder zur Auswahl frei, etwa wenn sich jemand vertippt hat.
      const memberId = action ? id(rawId) : me.id;
      if (action) { admin(); await guard(memberId); }
      const r = await db.prepare(`UPDATE members SET claimed = 0, code_hash = NULL WHERE id = ? AND role = 'mitglied' AND id <> ? AND NOT ${right("members.id")}`).bind(memberId, me.owner_id).run();
      if (!r.meta.changes) throw new Fail(400, "Dieses Profil braucht einen eigenen Zugangscode.");
      await db.prepare("DELETE FROM sessions WHERE member_id = ?").bind(memberId).run();
      return json({ ok: true });
    }
    case "POST joincode": {
      admin();
      const code = b.off === true ? "" : random(12);
      await db.prepare("UPDATE club SET join_hash = ?").bind(code ? await sha(code) : null).run();
      return json({ code: code.replace(/(.{4})(?=.)/g, "$1-") });
    }

    case "POST entries": {
      if (!mayFine && !mayCash) writer();
      if (!Array.isArray(b.entries) || !b.entries.length || b.entries.length > 500) throw new Fail(400, "Keine Buchungen");
      const rows = (b.entries as Body[]).map(entryRow);
      for (const kind of new Set(rows.map((e) => e.kind))) booking(kind);
      // Eine Anweisung für alle Zeilen: ganz oder gar nicht. Die IDs kommen vom Gerät,
      // ein erneutes Senden nach einem Funkloch bucht deshalb nichts doppelt.
      await addEntries(db, rows, me.id).run();
      return json({ ok: true });
    }
    case "PUT entries": {
      const old = await db.prepare("SELECT kind FROM entries WHERE id = ?").bind(id(rawId)).first<{ kind: string }>();
      booking(old?.kind);
      const voided = b.voided === true;
      await db.prepare("UPDATE entries SET voided_at = ?, voided_by = ? WHERE id = ?")
        .bind(voided ? new Date().toISOString() : null, voided ? me.id : null, id(rawId)).run();
      return json({ ok: true });
    }

    // --- Zahlungen: Mitglied meldet, Kassenwart prüft ---
    case "POST payments": {
      const key = id(b.id);
      if (key.length > 38) throw new Fail(400, "Ungültige ID");
      await db.prepare("INSERT INTO payments (id, member_id, cents, date, note) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(key, me.id, int(b, "cents", 1, 10_000_000), today(), str(b, "note", 80, true)).run();
      // Erneutes Senden derselben Meldung ist in Ordnung, eine zweite neben einer offenen nicht.
      if (!(await db.prepare("SELECT 1 FROM payments WHERE id = ? AND member_id = ?").bind(key, me.id).first())) throw new Fail(409, "Deine letzte Meldung wird noch geprüft.");
      return json({ ok: true });
    }
    case "DELETE payments":
      await db.prepare("DELETE FROM payments WHERE id = ? AND member_id = ? AND state = 'offen'").bind(id(rawId), me.id).run();
      return json({ ok: true });
    case "PUT payments": {
      cashing();
      const key = id(rawId), ok = b.ok === true, now = new Date().toISOString();
      const r = await db.batch([
        // Beides in einem Zug: Nur eine noch offene Meldung wird gebucht, und das genau einmal.
        ...(ok ? [db.prepare(`INSERT INTO entries (id, kind, member_id, label, qty, cents, date, created_by, created_at)
          SELECT 'z-' || id, 'zahlung', member_id, 'Zahlung', 1, cents, date, ?2, ?3 FROM payments WHERE id = ?1 AND state = 'offen'`).bind(key, me.id, now)] : []),
        db.prepare("UPDATE payments SET state = ?, reason = ?, checked_by = ?, checked_at = ? WHERE id = ? AND state = 'offen'")
          .bind(ok ? "bestaetigt" : "abgelehnt", str(b, "reason", 80, true), me.id, now, key),
      ]);
      if (!r.at(-1)!.meta.changes) throw new Fail(409, "Diese Meldung ist schon geprüft oder zurückgezogen.");
      return json({ ok: true });
    }

    case "PUT events":
      writer();
      await db.prepare(
        `INSERT INTO events (id, title, kind, starts_at, place, note, cancelled) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, starts_at = excluded.starts_at,
         place = excluded.place, note = excluded.note, cancelled = excluded.cancelled`,
      ).bind(id(rawId), str(b, "title"), oneOf(b, "kind", EVENT_KINDS), when(b, "starts_at", true),
        str(b, "place", 120, true), str(b, "note", 1000, true), int(b, "cancelled", 0, 1)).run();
      return json({ ok: true });

    case "PUT rsvps": {
      const memberId = id(b.member_id), eventId = id(rawId);
      // Wer den Strafenzettel überträgt, hält dabei auch fest, wer da war.
      if (!canWrite(me.role) && !mayFine) {
        if (memberId !== me.id) throw new Fail(403, "Du kannst nur für dich selbst antworten.");
        const ev = await db.prepare("SELECT starts_at FROM events WHERE id = ?").bind(eventId).first<{ starts_at: string }>();
        if (ev && ev.starts_at.slice(0, 10) < today()) throw new Fail(403, "Der Termin ist schon vorbei.");
      }
      await db.prepare("INSERT INTO rsvps VALUES (?, ?, ?) ON CONFLICT (event_id, member_id) DO UPDATE SET status = excluded.status")
        .bind(eventId, memberId, oneOf(b, "status", ["ja", "nein"] as const)).run();
      return json({ ok: true });
    }

    // Immer das eigene Gericht, eine fremde Mitglieds-ID nimmt der Server gar nicht erst an.
    case "PUT meals": {
      const eventId = id(rawId), dish = str(b, "dish", 80, true);
      const ev = await db.prepare("SELECT starts_at, cancelled FROM events WHERE id = ?").bind(eventId).first<{ starts_at: string; cancelled: number }>();
      if (!ev || ev.cancelled) throw new Fail(404, "Diesen Termin gibt es nicht mehr.");
      if (ev.starts_at.slice(0, 10) < today()) throw new Fail(403, "Der Termin ist schon vorbei.");
      await (dish ? db.prepare("INSERT INTO meals (event_id, member_id, dish) VALUES (?, ?, ?) ON CONFLICT (event_id, member_id) DO UPDATE SET dish = excluded.dish").bind(eventId, me.id, dish)
        : db.prepare("DELETE FROM meals WHERE event_id = ? AND member_id = ?").bind(eventId, me.id)).run();
      return json({ ok: true });
    }

    case "PUT penalties":
      writer();
      await db.prepare(
        `INSERT INTO penalties (id, name, cents, active, scope, slip) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, cents = excluded.cents, active = excluded.active, scope = excluded.scope, slip = excluded.slip`,
      ).bind(id(rawId), str(b, "name"), int(b, "cents", 1, 1_000_000), int(b, "active", 0, 1), oneOf(b, "scope", SCOPES), int(b, "slip", 0, 999)).run();
      return json({ ok: true });

    case "PUT members": {
      admin();
      const memberId = id(rawId);
      const active = int(b, "active", 0, 1);
      if (memberId === me.id && !active) throw new Fail(400, "Du kannst dich nicht selbst austragen.");
      await guard(memberId);
      // Rechte und Status stehen hier bewusst nicht: die ändert nur "PUT roles".
      await db.prepare(
        `INSERT INTO members (id, name, real_name, role, active, joined, slip, birthday, email) VALUES (?, ?, ?, 'mitglied', ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, real_name = excluded.real_name, active = excluded.active, joined = excluded.joined, slip = excluded.slip,
         birthday = excluded.birthday, email = excluded.email`,
      ).bind(memberId, str(b, "name", 40), str(b, "real_name", 60, true), active, when(b, "joined", false), int(b, "slip", 0, 999), born(b), mail(b)).run();
      return json({ ok: true });
    }
    case "POST members/code": {
      // Ein neuer Code macht den alten ungültig und meldet die anderen Geräte des Mitglieds ab.
      const memberId = id(rawId), code = random(12);
      if (memberId !== me.id) admin();
      await guard(memberId);
      const [r] = await db.batch([
        db.prepare("UPDATE members SET code_hash = ? WHERE id = ? AND active = 1").bind(await sha(code), memberId),
        db.prepare("DELETE FROM sessions WHERE member_id = ? AND token_hash <> ?").bind(memberId, tokenHash),
      ]);
      if (!r!.meta.changes) throw new Fail(404, "Mitglied nicht gefunden");
      return json({ code: code.match(/.{4}/g)!.join("-") });
    }

    case "PUT club":
      admin();
      await db.prepare("UPDATE club SET name = ?, dues_cents = ?, info = ? WHERE id = 1").bind(str(b, "name"), int(b, "dues_cents", 0, 1_000_000), str(b, "info", 4000, true)).run();
      return json({ ok: true });

    // --- Entwicklerbereich ---
    // Wer den Empfänger ändert, lenkt das Geld um. Deshalb darf das nur der Besitzer mit Passwort.
    case "PUT paypal": {
      dev();
      const text = str(b, "paypal", 200, true), name = text ? paypalName(text) : "";
      if (name === null) throw new Fail(400, "Das ist kein PayPal.Me-Link.");
      await db.prepare("UPDATE club SET paypal = ? WHERE id = 1").bind(name).run();
      return json({ ok: true });
    }
    // Das Gerät leitet aus dem Passwort per PBKDF2 einen Schlüssel ab und schickt nur diesen.
    // Hier liegt davon nur ein Hash. So bleibt die Rechenzeit im Gratistarif klein.
    case "POST devsalt": {
      owner();
      await db.prepare("UPDATE club SET dev_salt = ? WHERE dev_salt IS NULL").bind(random(26)).run();
      return json(await db.prepare("SELECT dev_salt AS salt FROM club").first());
    }
    case "POST devset": {
      owner();
      const key = str(b, "key", 64);
      if (!/^[0-9a-f]{64}$/.test(key)) throw new Fail(400, "Ungültiger Schlüssel");
      const hash = await sha(key);
      const r = me.dev_until > Date.now()
        ? await db.prepare("UPDATE club SET dev_hash = ?").bind(hash).run()
        : await db.prepare("UPDATE club SET dev_hash = ? WHERE dev_hash IS NULL").bind(hash).run();
      if (!r.meta.changes) throw new Fail(403, "Es gibt schon ein Passwort.");
      // Ein neues Passwort sperrt den Bereich auf allen anderen Geräten.
      await db.batch([
        db.prepare("UPDATE sessions SET dev_until = 0"),
        db.prepare("UPDATE sessions SET dev_until = ? WHERE token_hash = ?").bind(Date.now() + DEV_MINUTES * 60_000, tokenHash),
      ]);
      return json({ ok: true });
    }
    case "POST devopen": {
      owner();
      const now = Date.now();
      // Erst den Versuch zählen, dann prüfen: parallele Anfragen umgehen die Sperre so nicht.
      const c = await db.prepare(
        `UPDATE club SET dev_fails = CASE WHEN dev_fails >= 5 THEN 1 ELSE dev_fails + 1 END,
           dev_lock = CASE WHEN dev_fails = 4 THEN ?1 ELSE dev_lock END
         WHERE dev_lock < ?2 RETURNING dev_hash`,
      ).bind(now + 15 * 60_000, now).first<{ dev_hash: string | null }>();
      if (!c) throw new Fail(429, "Zu viele Versuche. Probier es in 15 Minuten noch einmal.");
      if (!c.dev_hash || c.dev_hash !== (await sha(str(b, "key", 64)))) throw new Fail(403, "Das Passwort stimmt nicht.");
      await db.batch([
        db.prepare("UPDATE club SET dev_fails = 0, dev_lock = 0"),
        db.prepare("UPDATE sessions SET dev_until = ? WHERE token_hash = ?").bind(now + DEV_MINUTES * 60_000, tokenHash),
      ]);
      return json({ ok: true });
    }
    case "POST devclose":
      await db.prepare("UPDATE sessions SET dev_until = 0 WHERE token_hash = ?").bind(tokenHash).run();
      return json({ ok: true });

    case "PUT roles": {
      owner();
      const memberId = id(rawId), role = oneOf(b, "role", ROLES);
      if (memberId === me.id && role !== "admin") throw new Fail(400, "Deine eigenen Rechte bleiben immer vollständig.");
      const statusIds = idList(b.status_ids);
      // Sonst könnte jemand über den Club-Link ein Profil wählen, das schon Rechte hat.
      if (memberId !== me.id && (await db.prepare("SELECT 1 FROM members WHERE id = ?1 AND claimed = 0 AND EXISTS (SELECT 1 FROM statuses WHERE (fines = 1 OR cash = 1) AND id IN (SELECT value FROM json_each(?2)))").bind(memberId, JSON.stringify(statusIds)).first()))
        throw new Fail(400, "Diesen Status kannst du vergeben, sobald sich das Mitglied angemeldet hat.");
      await db.batch([
        db.prepare("UPDATE members SET role = ? WHERE id = ?").bind(role, memberId),
        db.prepare("DELETE FROM member_statuses WHERE member_id = ?").bind(memberId),
        db.prepare("INSERT INTO member_statuses SELECT ?, value FROM json_each(?)").bind(memberId, JSON.stringify(statusIds)),
      ]);
      return json({ ok: true });
    }
    case "PUT statuses":
      owner();
      await db.prepare("INSERT INTO statuses (id, name, color, fines, cash, meals) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, color = excluded.color, fines = excluded.fines, cash = excluded.cash, meals = excluded.meals")
        .bind(id(rawId), str(b, "name", 30), int(b, "color", 0, 7), int(b, "fines", 0, 1), int(b, "cash", 0, 1), int(b, "meals", 0, 1)).run();
      return json({ ok: true });
    case "DELETE statuses":
      owner();
      await db.batch([
        db.prepare("DELETE FROM member_statuses WHERE status_id = ?").bind(id(rawId)),
        db.prepare("DELETE FROM statuses WHERE id = ?").bind(id(rawId)),
      ]);
      return json({ ok: true });

    case "POST import": {
      // Clubdaten aus einer Datei. Vorhandenes bleibt unverändert, ein zweiter Import schadet nicht.
      owner();
      const paypal = b.paypal === undefined ? "" : paypalName(str(b, "paypal", 200));
      if (paypal === null) throw new Fail(400, "Das ist kein PayPal.Me-Link.");
      const list = (key: string) => {
        const v = b[key] ?? [];
        if (!Array.isArray(v) || v.length > 2000 || v.some((x) => !x || typeof x !== "object")) throw new Fail(400, `In der Datei fehlt: ${key}`);
        return v as Body[];
      };
      const statuses = list("statuses").map((x) => ({ id: id(x.id), name: str(x, "name", 30), color: int(x, "color", 0, 7), fines: x.fines === undefined ? rightsByName(String(x.name)).fines : int(x, "fines", 0, 1), cash: x.cash === undefined ? rightsByName(String(x.name)).cash : int(x, "cash", 0, 1), meals: x.meals === undefined ? rightsByName(String(x.name)).meals : int(x, "meals", 0, 1) }));
      const penalties = list("penalties").map((x) => ({ id: id(x.id), name: str(x, "name"), cents: int(x, "cents", 1, 1_000_000), scope: oneOf(x, "scope", SCOPES), slip: int(x, "slip", 0, 999) }));
      const members = list("members").map((x) => ({
        id: id(x.id), name: str(x, "name", 40), real_name: str(x, "real_name", 60, true), role: oneOf(x, "role", ROLES), status_ids: idList(x.status_ids), joined: when(x, "joined", false), slip: int(x, "slip", 0, 999),
        birthday: born({ birthday: "", ...x }), email: mail({ email: "", ...x }), owner: x.owner === true,
      }));
      const events = list("events").map((x) => ({ id: id(x.id), title: str(x, "title"), kind: oneOf(x, "kind", EVENT_KINDS), starts_at: when(x, "starts_at", true) }));
      // "owner" steht in der Datei für den, der sie importiert.
      const entries = list("entries").map((x) => entryRow(x.member_id === "owner" ? { ...x, member_id: me.id } : x));
      if (![statuses, penalties, members, events, entries].some((x) => x.length)) throw new Fail(400, "In der Datei stehen keine Clubdaten.");
      const mine = members.find((m) => m.owner);
      await db.batch([
        ...(b.name === undefined ? [] : [db.prepare("UPDATE club SET name = ?, dues_cents = ?, info = ?").bind(str(b, "name"), int(b, "dues_cents", 0, 1_000_000), str(b, "info", 4000, true))]),
        // Einen schon hinterlegten Empfänger ersetzt der Import nie. Das geht nur von Hand.
        ...(paypal ? [db.prepare("UPDATE club SET paypal = ? WHERE paypal = ''").bind(paypal)] : []),
        db.prepare("INSERT INTO statuses (id, name, color, fines, cash, meals) SELECT value ->> 'id', value ->> 'name', value ->> 'color', value ->> 'fines', value ->> 'cash', value ->> 'meals' FROM json_each(?) WHERE true ON CONFLICT DO NOTHING").bind(JSON.stringify(statuses)),
        db.prepare("INSERT INTO penalties (id, name, cents, scope, slip) SELECT value ->> 'id', value ->> 'name', value ->> 'cents', value ->> 'scope', value ->> 'slip' FROM json_each(?) WHERE true ON CONFLICT DO NOTHING").bind(JSON.stringify(penalties)),
        db.prepare("INSERT INTO members (id, name, real_name, role, joined, slip, birthday, email) SELECT value ->> 'id', value ->> 'name', value ->> 'real_name', value ->> 'role', value ->> 'joined', value ->> 'slip', value ->> 'birthday', value ->> 'email' FROM json_each(?) WHERE true ON CONFLICT DO NOTHING")
          .bind(JSON.stringify(members.filter((m) => !m.owner))),
        db.prepare("INSERT INTO events (id, title, kind, starts_at) SELECT value ->> 'id', value ->> 'title', value ->> 'kind', value ->> 'starts_at' FROM json_each(?) WHERE true ON CONFLICT DO NOTHING").bind(JSON.stringify(events)),
        db.prepare("UPDATE members SET real_name = coalesce(?, real_name), joined = coalesce(?, joined), slip = coalesce(?, slip), birthday = coalesce(?, birthday), email = coalesce(?, email) WHERE id = ?")
          .bind(mine?.real_name ?? null, mine?.joined ?? null, mine?.slip ?? null, mine?.birthday || null, mine?.email || null, me.id),
        // Nur wer noch keinen Status hat, bekommt den aus der Datei. Eigene Änderungen bleiben so erhalten.
        // Schriftführer und Kassenwart vergibt der Besitzer selbst, wenn sich alle angemeldet haben.
        db.prepare(`INSERT INTO member_statuses SELECT value ->> 'm', value ->> 's' FROM json_each(?)
          WHERE value ->> 'm' NOT IN (SELECT member_id FROM member_statuses)
            AND (value ->> 'm' = ? OR value ->> 's' NOT IN (SELECT id FROM statuses WHERE fines = 1 OR cash = 1))`)
          .bind(JSON.stringify(members.flatMap((m) => m.status_ids.map((s) => ({ m: m.owner ? me.id : m.id, s })))), me.id),
        addEntries(db, entries, me.id),
      ]);
      return json({ ok: true });
    }
  }
  throw new Fail(404, "Nicht gefunden");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      if (String(e).includes("FOREIGN KEY")) return json({ error: "Verweis auf einen unbekannten Eintrag." }, 400);
      console.error(e);
      return json({ error: "Auf dem Server ist etwas schiefgelaufen." }, 500);
    }
  },
};
