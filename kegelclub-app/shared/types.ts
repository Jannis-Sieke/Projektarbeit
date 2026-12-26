export type Role = "admin" | "pflege" | "mitglied";
export type EntryKind = "strafe" | "beitrag" | "zahlung" | "einnahme" | "ausgabe";
export type EventKind = "kegeln" | "tour" | "sonstiges";
export type RsvpStatus = "ja" | "nein";

export type Scope = "einer" | "andere" | "alle";

export interface Club { name: string; dues_cents: number; owner_id: string; info: string; /** Name aus dem PayPal.Me-Link, sonst leer. */ paypal: string; /** Ob gerade ein gemeinsamer Club-Link gilt. */ join: number }
export interface Status { id: string; name: string; color: number; /** Darf Strafen eintragen und löschen. */ fines: number; /** Prüft und bucht Zahlungen, bucht Einnahmen und Ausgaben. */ cash: number; /** Kopiert die Essensliste. */ meals: number }
/** Von einem Mitglied gemeldete Zahlung. Erst die Bestätigung bucht sie. */
export interface Payment { id: string; member_id: string; cents: number; date: string; note: string; state: "offen" | "bestaetigt" | "abgelehnt"; reason: string; checked_by: string | null }
export interface Member {
  id: string;
  /** Clubname, wird überall angezeigt. */
  name: string;
  real_name: string; role: Role; active: number; joined: string; status_ids: string[];
  /** Spalte auf dem Strafenzettel, 0 ohne festen Platz. */
  slip: number;
  /** Leer, wenn nicht hinterlegt. Die E-Mail sehen nur Admins und das Mitglied selbst. */
  birthday: string; email: string;
  /** Version des Profilbilds oder leer. claimed: Jemand hat sich mit diesem Profil angemeldet. */
  photo: string; claimed: number;
}
export interface Penalty { id: string; name: string; cents: number; active: number; scope: Scope; /** Zeile auf dem Strafenzettel, 0 wenn sie dort fehlt. */ slip: number }
export interface ClubEvent {
  id: string; title: string; kind: EventKind; starts_at: string;
  place: string; note: string; cancelled: number;
}
/** Gericht eines Mitglieds für einen Termin. */
export interface Meal { event_id: string; member_id: string; dish: string }
export interface Rsvp { event_id: string; member_id: string; status: RsvpStatus }
export interface Entry {
  id: string; kind: EntryKind; member_id: string | null; event_id: string | null;
  penalty_id: string | null; label: string; qty: number; cents: number; date: string;
  created_by: string; cause_id: string | null; group_id: string | null;
}
export interface State {
  /** Nur für den Besitzer gesetzt: ob das Passwort für den PayPal-Empfänger festgelegt und eingegeben ist. */
  dev: "neu" | "zu" | "offen" | null;
  statuses: Status[];
  me: string; club: Club; members: Member[]; penalties: Penalty[];
  events: ClubEvent[]; rsvps: Rsvp[]; meals: Meal[]; entries: Entry[];
  /** Neueste zuerst. Der Kassenwart sieht alle, sonst jeder nur die eigenen. */
  payments: Payment[];
}
