import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Bar } from "../shared/logic.ts";
import type { Member } from "../shared/types.ts";
import { Logo, useClub } from "./ui.tsx";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Kürzel eines Mitglieds in seiner festen Farbe. Der Name steht immer daneben. */
export function Avatar({ id, big, huge }: { id: string; big?: boolean; huge?: boolean }) {
  const { s } = useClub();
  const m = s.members.find((x) => x.id === id);
  if (!m) return null;
  const size = huge ? "avatar huge" : big ? "avatar big" : "avatar";
  // Im Entwurf steht das Bild selbst im Feld, sonst nur seine Version.
  if (m.photo) return <img className={size} alt="" src={m.photo.startsWith("data:") ? m.photo : `/api/photo/${id}?v=${m.photo}`} />;
  // Nach ID sortiert, damit ein neuer Name die Farben nicht verschiebt.
  const at = s.members.map((x) => x.id).sort().indexOf(id);
  const short = m.real_name.trim() ? m.real_name.trim().split(/\s+/).filter((_, i, a) => !i || i === a.length - 1).map((w) => w[0]).join("") : m.name.slice(0, 2);
  return <Initials size={size} at={at} text={short} />;
}
/** Der goldene Winkel hält auch benachbarte Mitglieder farblich auseinander. */
export const Initials = ({ size, at, text }: { size: string; at: number; text: string }) => (
  <span className={size} aria-hidden="true" style={{ "--h": Math.round((at * 137.5) % 360) } as CSSProperties}>{text.toUpperCase()}</span>
);
export const Faces = ({ of, max = 5 }: { of: Pick<Member, "id">[]; max?: number }) => (
  <span className="faces" aria-hidden="true">{of.slice(0, max).map((m) => <Avatar key={m.id} id={m.id} />)}</span>
);

const seen = new Map<string, number>();
/** Zahl, die beim ersten Zeigen und nach jeder Änderung zum neuen Wert läuft. */
export function Count({ id, value, format }: { id: string; value: number; format: (n: number) => string }) {
  const [now, setNow] = useState(() => (calm() ? value : seen.get(id) ?? 0));
  const shown = useRef(now);
  useEffect(() => {
    const from = shown.current, start = performance.now();
    const set = (n: number) => { shown.current = n; setNow(n); };
    seen.set(id, value);
    if (from === value || calm()) { set(value); return; }
    let frame = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - start) / 700));
      set(p === 1 ? value : Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [id, value]);
  return <>{format(now)}</>;
}

const shape = "M10 1c2.600 0 4 2 4 4.500 0 2.500-1.400 4-1.400 6.500 0 4.500 4.400 8 4.400 16 0 6-1.800 11-3 14.500H6C4.800 39 3 34 3 28c0-8 4.400-11.500 4.400-16C7.400 9.500 6 8 6 5.500 6 3 7.400 1 10 1Z";
const Pin = () => <svg viewBox="0 0 20 44" aria-hidden="true"><path d={shape} /><path className="ring" d="M7.300 10.500h5.400M7.200 13.500h5.600" /></svg>;

const ease = "cubic-bezier(.3, .7, .4, 1)";
const wobble: Keyframe[] = [{ rotate: "0deg" }, { rotate: "-16deg" }, { rotate: "12deg" }, { rotate: "-7deg" }, { rotate: "3deg" }, { rotate: "0deg" }];
const hop: Keyframe[] = [{ translate: "0 0" }, { translate: "0 -14px", easing: "ease-in" }, { translate: "0 0" }, { translate: "0 -4px" }, { translate: "0 0" }];
const move = (el: Element | null | undefined, frames: Keyframe[], duration: number, delay = 0) => { if (el && !calm()) el.animate(frames, { duration, delay, easing: ease }); };

/** Ein Kegel je Mitglied, bei einer Zusage leuchtet er. Antippen sagt, wer es ist. */
export function PinRow({ people }: { people: { id: string; up: boolean; text: string }[] }) {
  const row = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState("");
  const yes = people.filter((p) => p.up).length, before = useRef(yes);
  useEffect(() => {
    // Eine neue Zusage lässt die ganze Reihe einmal hüpfen.
    if (yes > before.current) row.current!.querySelectorAll("svg").forEach((el, i) => move(el, hop, 520, i * 32));
    before.current = yes;
  }, [yes]);
  return (
    <div className="pin-box">
      <div className="pins" ref={row} role="group" aria-label={`${yes} von ${people.length} haben zugesagt`}>
        {/* Nach Platz statt nach Person, damit nur der neue Kegel aufsteht. */}
        {people.map((p, i) => (
          <button type="button" key={i} aria-label={p.text} className={p.up ? "up" : ""} aria-pressed={sel === p.id} style={{ "--i": i } as CSSProperties}
            onClick={(e) => { setSel(p.id); move(e.currentTarget.firstElementChild, wobble, 650); }}><Pin /></button>
        ))}
      </div>
      <p className="pin-name" role="status">{people.find((p) => p.id === sel)?.text ?? "Tippe auf einen Kegel, um zu sehen, wer es ist."}</p>
    </div>
  );
}

/** Aufsteigende Bierbläschen. Die Verteilung ist fest, wirkt aber zufällig. */
export const Bubbles = ({ n, once }: { n: number; once?: boolean }) => (
  <span className={once ? "bubbles once" : "bubbles"} aria-hidden="true">{Array.from({ length: n }, (_, i) => (
    <i key={i} style={{ "--x": `${(i * 61.8 + 7) % 100}%`, "--size": `${4 + ((i * 5) % 7)}px`, "--slow": `${9 + ((i * 4) % 7)}s`, "--late": `${-((i * 3.7) % 13)}s`, "--i": i } as CSSProperties} />
  ))}</span>
);

/** Antippen lässt den Bock kurz nicken und das Bier sprudeln. */
export function LiveLogo() {
  const [n, setN] = useState(0);
  return (
    <span className="live-logo" onClick={(e) => { setN(n + 1); move(e.currentTarget.firstElementChild, [{ rotate: "0deg", scale: "1" }, { rotate: "-7deg", scale: "1.05" }, { rotate: "6deg", scale: "1.05" }, { rotate: "-3deg", scale: "1.02" }, { rotate: "0deg", scale: "1" }], 600); }}>
      <Logo />{n > 0 && <Bubbles key={n} n={14} once />}
    </span>
  );
}

/** Wie viele Kegel zur Strafe fallen. Beim Kranz bleibt der König stehen, in der Gosse fällt keiner. */
export const pinsFor = (names: string[]) => {
  const has = (r: RegExp) => names.some((n) => r.test(n));
  return has(/alle neune/i) ? 9 : has(/kranz/i) ? 8 : names.length > 0 && names.every((n) => /goss/i.test(n)) ? 0 : 5;
};
/** Kurzer Wurf nach dem Eintragen. */
export function Throw({ fell }: { fell: number }) {
  const falls = (i: number) => (fell === 8 ? i !== 4 : i < fell);
  return (
    <div className={fell ? "throw" : "throw gutter"} aria-hidden="true">
      <i className="ball" />
      {Array.from({ length: 9 }, (_, i) => <span key={i} className={falls(i) ? "falls" : ""} style={{ "--i": i } as CSSProperties}><Pin /></span>)}
    </div>
  );
}

/** Die ersten drei auf dem Treppchen. */
export function Podium({ bars, format, onPick }: { bars: Bar[]; format: (n: number) => string; onPick: (id: string) => void }) {
  return (
    <ol className="podium">{bars.slice(0, 3).map((b, i) => (
      <li key={b.id} className={`p${i + 1}`}><button type="button" onClick={() => onPick(b.id)}>
        <Avatar id={b.id} big /><b>{b.name}</b><span className="num">{format(b.value)}</span><span className="step"><span className="sr">Platz </span>{i + 1}</span>
      </button></li>
    ))}</ol>
  );
}

/** Verlauf und Säulen im Kleinformat für die Kacheln. Die Unterseite zeigt sie mit Werten. */
export const MiniColumns = ({ values }: { values: number[] }) => {
  const max = Math.max(1, ...values);
  return <span className="mini" aria-hidden="true">{values.map((v, i) => <i key={i} style={{ height: `${Math.max(6, (v / max) * 100)}%` }} />)}</span>;
};
export const MiniLine = ({ values }: { values: number[] }) => {
  if (values.length < 2) return null;
  const low = Math.min(0, ...values), high = Math.max(1, ...values);
  const d = values.map((v, i) => `${i ? "L" : "M"}${(i / (values.length - 1)) * 60} ${28 - ((v - low) / (high - low)) * 26}`).join("");
  return <svg className="mini" viewBox="0 0 60 30" aria-hidden="true"><path d={d} /></svg>;
};
