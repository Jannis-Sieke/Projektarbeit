import { useState } from "react";
import { mealDeadline, mealList, mealText, today } from "../shared/logic.ts";
import type { ClubEvent } from "../shared/types.ts";
import { Avatar } from "./live.tsx";
import { Icon, dayLong, useClub } from "./ui.tsx";

export const cutlery = "M7 3v7M4.500 3v4.500a2.500 2.500 0 0 0 5 0V3M7 10v11M17 13v8M17 13c-2.500 0-3-2-3-5 0-3 1.500-5 3-5Z";

/** Der nächste Kegelabend, für den Essen bestellt wird. */
export function useMealEvent() {
  const { s } = useClub();
  return s.events.find((e) => e.kind === "kegeln" && !e.cancelled && e.starts_at.slice(0, 10) >= today());
}

function Deadline({ ev }: { ev: ClubEvent }) {
  const last = mealDeadline(ev), late = last < today();
  return <p className={late ? "deadline late" : "deadline"}>{late ? "Die Bestellung ist wohl schon raus. Sag dem Vorstand Bescheid, wenn du noch etwas änderst." : <>Bitte bis <b>{last === today() ? "heute" : dayLong(last)}</b> eintragen</>}</p>;
}

/** Eingabe nur für das eigene Gericht. */
function MyDish({ ev }: { ev: ClubEvent }) {
  const { s, me, save } = useClub();
  const mine = s.meals.find((x) => x.event_id === ev.id && x.member_id === me.id)?.dish ?? "";
  const [dish, setDish] = useState(mine);
  const [busy, setBusy] = useState(false);
  const before = s.events.filter((e) => e.starts_at < ev.starts_at).reverse().map((e) => s.meals.find((x) => x.event_id === e.id && x.member_id === me.id)?.dish).find(Boolean);
  const send = async (text: string) => { setBusy(true); if (await save("PUT", `meals/${ev.id}`, { dish: text.trim() }, text.trim() ? "Dein Essen ist eingetragen" : "Dein Essen ist gelöscht")) setDish(text.trim()); setBusy(false); };
  const changed = dish.trim() !== mine;
  return (
    <form className="dish" onSubmit={(e) => { e.preventDefault(); if (changed && !busy) void send(dish); }}>
      <label htmlFor="my-dish">Dein Gericht</label>
      <div><input id="my-dish" maxLength={80} autoComplete="off" enterKeyHint="done" value={dish} onChange={(e) => setDish(e.target.value)} placeholder="Zum Beispiel Schnitzel mit Pommes" />
        {changed ? <button className="primary" disabled={busy}>{dish.trim() ? "Speichern" : "Löschen"}</button> : mine && <span className="ok"><Icon d="M5 12l5 5 9-10" />Eingetragen</span>}</div>
      {!mine && !dish && before && <button type="button" className="again" disabled={busy} onClick={() => send(before)}>Wie zuletzt: {before}</button>}
    </form>
  );
}

/** Karte auf der Startseite. */
export function MealCard() {
  const { s, me } = useClub();
  const ev = useMealEvent();
  if (!ev) return null;
  const { dishes } = mealList(s, ev.id), out = s.rsvps.some((r) => r.event_id === ev.id && r.member_id === me.id && r.status === "nein");
  return (
    <section className="meal">
      <h2><Icon d={cutlery} />Was isst du?</h2>
      {out ? <p className="hint">Du bist diesmal raus. Wähle „Dabei“, wenn du doch kommst und etwas essen möchtest.</p> : <><Deadline ev={ev} /><MyDish key={ev.id} ev={ev} /></>}
      <a className="link" href="#termine/essen">{dishes.length ? `Liste ansehen, ${dishes.length} ${dishes.length === 1 ? "Gericht" : "Gerichte"}` : "Liste ansehen"}</a>
    </section>
  );
}

/** Ganze Liste. Alle sehen sie, kopieren kann sie der Vorstand. */
export function MealPage() {
  const { s, me, meals: mayCopy } = useClub();
  const ev = useMealEvent();
  const [note, setNote] = useState("");
  if (!ev) return <p className="hint">Sobald ein Kegelabend geplant ist, tragt ihr hier euer Essen ein.</p>;
  const { dishes, open, out } = mealList(s, ev.id), text = mealText(s, ev);
  const copy = () => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => setNote("ok"), () => setNote("manual"));
  return (
    <div className="meal">
      <p className="when"><b>{ev.title}</b> am {dayLong(ev.starts_at)}, {ev.starts_at.slice(11)} Uhr</p>
      {!out.some((m) => m.id === me.id) && <><Deadline ev={ev} /><MyDish key={ev.id} ev={ev} /></>}
      <h2>{dishes.length ? `${dishes.length} ${dishes.length === 1 ? "Gericht" : "Gerichte"}` : "Noch keine Gerichte"}</h2>
      {!!dishes.length && <ul className="menu">{dishes.map(({ m, dish }) => <li key={m.id} className={m.id === me.id ? "me" : ""}><Avatar id={m.id} /><span><small>{m.name}</small><b>{dish}</b></span></li>)}</ul>}
      {!!open.length && <p className="hint"><b>Noch offen:</b> {open.map((m) => m.name).join(", ")}</p>}
      {!!out.length && <p className="hint"><b>Nicht dabei:</b> {out.map((m) => m.name).join(", ")}</p>}
      {mayCopy && !!dishes.length && <button type="button" className="primary wide" onClick={copy}>{note === "ok" ? "Liste kopiert" : "Liste kopieren"}</button>}
      {mayCopy && note === "manual" && <label className="field"><span>Kopieren ging nicht. Markiere den Text von Hand:</span><textarea id="meal-text" readOnly rows={8} value={text} onFocus={(e) => e.target.select()} /></label>}
    </div>
  );
}
