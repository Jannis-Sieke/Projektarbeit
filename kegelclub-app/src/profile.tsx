import { useEffect, useRef, useState, type PointerEvent } from "react";
import { today } from "../shared/logic.ts";
import { call } from "./api.ts";
import { Avatar } from "./live.tsx";
import { Dialog, Field, Form, useClub } from "./ui.tsx";

const SIZE = 320;
/** Bild wählen, Ausschnitt verschieben, verkleinert speichern. Das Original verlässt das Gerät nicht. */
export function PhotoPicker({ id }: { id: string }) {
  const { s, save } = useClub();
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const has = !!s.members.find((m) => m.id === id)?.photo;
  const scale = img ? (SIZE / Math.min(img.width, img.height)) * zoom : 1;
  // Der Ausschnitt bleibt immer ganz im Bild.
  const limit = (x: number, y: number, k = scale) => {
    const mx = Math.max(0, (img!.width * k - SIZE) / 2), my = Math.max(0, (img!.height * k - SIZE) / 2);
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  };
  useEffect(() => {
    if (!img) return;
    const c = canvas.current!.getContext("2d")!, w = img.width * scale, h = img.height * scale;
    c.fillStyle = "#141413"; c.fillRect(0, 0, SIZE, SIZE);
    c.imageSmoothingQuality = "high";
    c.drawImage(img, (SIZE - w) / 2 + at.x, (SIZE - h) / 2 + at.y, w, h);
  }, [img, scale, at]);
  const read = async (file?: File) => {
    if (!file) return;
    try { setImg(await createImageBitmap(file, { imageOrientation: "from-image" })); setZoom(1); setAt({ x: 0, y: 0 }); setError(""); }
    catch { setError("Dieses Bild lässt sich nicht öffnen. Nimm am besten ein JPG oder PNG."); }
  };
  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!e.buttons) return;
    const k = SIZE / e.currentTarget.clientWidth;
    setAt((a) => limit(a.x + e.movementX * k, a.y + e.movementY * k));
  };
  const store = async (data: string, done: string) => { setBusy(true); if (await save("PUT", `photo/${id}`, { data }, done)) setImg(null); setBusy(false); };
  return (
    <div className="photo">
      {img ? <canvas ref={canvas} width={SIZE} height={SIZE} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} aria-label="Bildausschnitt, zum Verschieben ziehen" /> : <Avatar id={id} huge />}
      <div>
        {img ? <>
          <label className="field"><span>Vergrößern</span><input id="photo-zoom" type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => { const z = Number(e.target.value); setZoom(z); setAt((a) => limit(a.x, a.y, (scale / zoom) * z)); }} /></label>
          <p className="actions"><button type="button" className="primary" disabled={busy} onClick={() => store(canvas.current!.toDataURL("image/jpeg", 0.82), "Profilbild gespeichert")}>Bild übernehmen</button>
            <button type="button" onClick={() => setImg(null)}>Abbrechen</button></p>
        </> : <p className="actions">
          <label className="button">{has ? "Bild ändern" : "Bild hinzufügen"}<input id="photo-file" className="sr" type="file" accept="image/*" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {has && <button type="button" disabled={busy} onClick={() => store("", "Profilbild entfernt")}>Entfernen</button>}
        </p>}
        {error && <p className="warn" role="alert">{error}</p>}
      </div>
    </div>
  );
}

/** Eigenes Profil. Beim ersten Anmelden erscheint es als Begrüßung. */
export function ProfileSheet({ welcome, onClose }: { welcome?: boolean; onClose: () => void }) {
  const { s, me, fines, cash, save, reload } = useClub();
  const [birthday, setBirthday] = useState(me.birthday);
  const [email, setEmail] = useState(me.email);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const run = (f: () => Promise<unknown>) => f().then(() => setError(""), (e: Error) => setError(e.message));
  return (
    <Dialog title={welcome ? `Willkommen, ${me.name}` : "Dein Profil"} onClose={onClose}>
      {welcome && <p>Schön, dass du bei {s.club.name} dabei bist. Wenn du magst, füge noch ein Foto hinzu. Das geht auch später.</p>}
      <PhotoPicker id={me.id} />
      {welcome ? <button type="button" className="primary wide" onClick={onClose}>Los geht's</button> : <Form label="Speichern" onSubmit={async () => { if (await save("PUT", "profile", { birthday, email }, "Profil gespeichert")) onClose(); }}>
        <Field label="Geburtstag" hint="Alle im Club sehen ihn."><input id="me-birthday" type="date" max={today()} value={birthday} onChange={(e) => setBirthday(e.target.value)} /></Field>
        <Field label="E-Mail" hint="Sichtbar nur für Admins und dich."><input id="me-email" type="email" maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      </Form>}
      {!welcome && <><h3>Weiteres Gerät</h3>
        {code ? <><p className="code">{code}</p><p className="hint">Gib diesen Code auf dem anderen Gerät ein. Er wird nur jetzt angezeigt, behalte ihn für dich.</p></>
          : <><p className="hint">Mit einem eigenen Code meldest du dich auch auf dem Computer an. Ein neuer Code meldet deine anderen Geräte ab.</p>
            <button type="button" className="wide" onClick={() => run(async () => setCode((await call("POST", `members/${me.id}/code`, {})).code))}>Code erstellen</button></>}</>}
      {me.role === "mitglied" && !fines && !cash && <button type="button" className="link" onClick={() => run(async () => { await call("POST", "leave", {}); onClose(); await reload(); })}>Falsches Profil erwischt? Neu auswählen</button>}
      {error && <p className="warn" role="alert">{error}</p>}
    </Dialog>
  );
}

/** Gemeinsamer Link für die Gruppe und wer sein Profil schon hat. */
export function InviteSheet({ onClose }: { onClose: () => void }) {
  const { s, save, reload } = useClub();
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const waiting = s.members.filter((m) => m.active && !m.claimed);
  const text = `Hier geht es zur App von ${s.club.name}: ${location.origin}/#einladung-${code}\nBeim ersten Öffnen wählst du dein Profil aus.`;
  const create = async () => { try { setCode((await call("POST", "joincode", {})).code); setNote(""); await reload(); } catch (e) { setNote((e as Error).message); } };
  return (
    <Dialog title="Mitglieder einladen" onClose={onClose}>
      <p>Ein Link für alle: Wer ihn öffnet, wählt beim ersten Mal sein Profil aus. Danach ist es belegt und kein anderer kann es nehmen.</p>
      {code ? <>
        <p className="code">{code}</p>
        <button type="button" className="primary wide" onClick={() => navigator.clipboard.writeText(text).then(() => setNote("Einladung kopiert"), () => setNote("Kopieren ging nicht. Gib den Code von Hand weiter."))}>Einladung kopieren</button>
        <p className="hint">Der Link wird nur jetzt angezeigt. Schick ihn nur in eure Gruppe.</p>
      </> : <button type="button" className="primary wide" onClick={create}>{s.club.join ? "Neuen Club-Link erstellen" : "Club-Link erstellen"}</button>}
      {!code && !!s.club.join && <p className="hint">Es gibt schon einen Link. Ein neuer macht ihn ungültig. Wer sein Profil schon hat, bleibt angemeldet.</p>}
      {!!s.club.join && <button type="button" className="wide" onClick={async () => { if (await save("POST", "joincode", { off: true }, "Club-Link abgeschaltet")) setCode(""); }}>Link abschalten</button>}
      {note && <p role="status">{note}</p>}
      <h3>{waiting.length ? "Noch nicht angemeldet" : "Alle sind angemeldet"}</h3>
      {!!waiting.length && <p className="hint">{waiting.map((m) => m.name).join(", ")}</p>}
      <p className="hint">Wer mehr als Ansehen darf, steht zur Sicherheit nicht zur Auswahl und braucht einen eigenen Code. Den erstellst du beim jeweiligen Mitglied.</p>
    </Dialog>
  );
}
