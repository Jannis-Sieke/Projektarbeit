export type Role = "admin" | "pflege" | "mitglied";
export type EntryKind = "strafe" | "beitrag" | "zahlung" | "einnahme" | "ausgabe";
export type EventKind = "kegeln" | "tour" | "sonstiges";
export type RsvpStatus = "ja" | "nein" | "offen";

export interface Club { name: string; dues_cents: number }
export interface Member { id: string; name: string; role: Role; active: number; joined: string }
export interface Penalty { id: string; name: string; cents: number; active: number }
export interface ClubEvent {
  id: string; title: string; kind: EventKind; starts_at: string;
  place: string; note: string; cancelled: number;
}
export interface Rsvp { event_id: string; member_id: string; status: RsvpStatus }
export interface Entry {
  id: string; kind: EntryKind; member_id: string | null; event_id: string | null;
  penalty_id: string | null; label: string; qty: number; cents: number; date: string;
  created_by: string;
}
export interface State {
  me: string; club: Club; members: Member[]; penalties: Penalty[];
  events: ClubEvent[]; rsvps: Rsvp[]; entries: Entry[];
}
