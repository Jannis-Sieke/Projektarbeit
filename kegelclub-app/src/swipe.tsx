import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ClubView, Events, Home, Money, Stats } from "./views.tsx";

export interface Place { tab: string; sub: string }
/** Bleibt beim Ziehen unverändert, damit nur die Nachbarseite neu gezeichnet wird. */
const View = memo(function View({ tab, sub }: Place) {
  const V = { start: Home, kasse: Money, termine: Events, statistik: Stats, club: ClubView }[tab];
  return V ? <V sub={sub} /> : null;
});

/** Elemente, die waagerechtes Ziehen selbst brauchen. */
const busy = (el: Element) => {
  if (el.closest(".plot, input, select, textarea")) return true;
  for (let e: Element | null = el; e && e.tagName !== "MAIN"; e = e.parentElement)
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  return false;
};

/** Zeigt die aktuelle Seite. Beim Wischen läuft die Nachbarseite neben ihr mit, beide folgen dem Finger. */
export function Pager({ tab, sub, dir, order, note, onTurn }: Place & { dir: string; order: string[]; note: ReactNode; onTurn: (to: Place) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<(Place & { side: 1 | -1; top: number }) | null>(null);
  const at = order.indexOf(tab);
  const near = (side: 1 | -1): Place | null => {
    if (sub) return side < 0 ? { tab, sub: "" } : null;
    const next = order[at + side];
    return next ? { tab: next, sub: "" } : null;
  };
  const live = useRef({ near, onTurn });
  useLayoutEffect(() => { live.current = { near, onTurn }; });

  useEffect(() => {
    const el = box.current!, mark = document.querySelector<HTMLElement>(".mark");
    let on = false, locked = false, x = 0, y = 0, dx = 0, width = 1, to: Place | null = null, trail: [number, number][] = [], settle: (() => void) | null = null;
    const show = (d: number) => {
      dx = d;
      el.style.transform = d ? `translate3d(${d}px, 0, 0)` : "";
      // Der Strich in der Leiste wandert mit, nicht aber beim Zurück von einer Unterseite.
      if (mark) { mark.style.transition = d ? "none" : ""; mark.style.setProperty("--drag", to && !to.sub && to.tab !== el.dataset.tab ? String(-d / width) : "0"); }
    };
    // Berührungen melden sich immer beim zuerst getroffenen Element, auch wenn dessen Seite inzwischen weg ist.
    let held: EventTarget | null = null;
    const hold = (t: EventTarget | null) => {
      if (held) { held.removeEventListener("touchmove", move as EventListener); held.removeEventListener("touchend", end); held.removeEventListener("touchcancel", end); }
      held = t;
      if (t) { t.addEventListener("touchmove", move as EventListener, { passive: false }); t.addEventListener("touchend", end); t.addEventListener("touchcancel", end); }
    };
    const start = (e: TouchEvent) => {
      const p = e.touches[0]!;
      settle?.();
      // Erst nach dem Umblättern nachsehen, was wirklich unter dem Finger liegt.
      const t = document.elementFromPoint(p.clientX, p.clientY);
      on = false; hold(null);
      // Der äußerste Rand gehört der Zurück-Geste des Handys.
      if (e.touches.length > 1 || !t || !el.contains(t) || p.clientX < 22 || p.clientX > innerWidth - 22 || busy(t)) return;
      hold(e.target); on = true; locked = false; x = p.clientX; y = p.clientY; width = el.clientWidth;
    };
    const move = (e: TouchEvent) => {
      if (!on) return;
      if (e.touches.length > 1) return end();
      const p = e.touches[0]!, mx = p.clientX - x, my = p.clientY - y;
      if (!locked) {
        if (Math.hypot(mx, my) < 7) return;
        if (Math.abs(mx) < Math.abs(my) * 1.3) { on = false; return; }
        const side = mx < 0 ? 1 : -1;
        locked = true; trail = []; to = live.current.near(side);
        // Ab hier zählt der Weg, damit die Seite beim Losziehen nicht springt.
        x = p.clientX;
        el.style.willChange = "transform";
        if (to) flushSync(() => setPeek({ ...to!, side, top: Math.max(0, scrollY - el.offsetTop) }));
      }
      if (e.cancelable) e.preventDefault();
      const d = p.clientX - x, side = facing();
      trail.push([e.timeStamp, p.clientX]);
      trail = trail.filter(([t]) => e.timeStamp - t < 90);
      // Ohne Nachbarseite gibt die Seite nur ein Stück nach.
      show(side && d * side > 0 ? d * 0.15 : to ? Math.max(-width, Math.min(width, d)) : d * 0.2);
    };
    /** Zugrichtung, in die es nicht weitergeht: entgegen der eingeblendeten Nachbarseite. */
    const facing = () => { const m = el.querySelector<HTMLElement>("main[data-side]"); return m ? Number(m.dataset.side) : 0; };
    const end = () => {
      if (!on || !locked) { on = false; return; }
      on = false;
      const side = facing(), from = dx, target = to, [a, b] = [trail[0], trail.at(-1)];
      const speed = a && b && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
      const turn = !!target && from * side < 0 && speed * side < 0.15 && (Math.abs(from) > width * 0.35 || speed * side < -0.25);
      const goal = turn ? -side * width : 0, left = Math.abs(goal - from);
      const done = () => {
        settle = null; run?.cancel(); clearTimeout(timer);
        flushSync(() => { setPeek(null); if (turn) live.current.onTurn(target!); });
        to = null; show(0); el.style.willChange = "";
        if (turn) scrollTo(0, Math.min(scrollY, el.offsetTop));
      };
      let run: Animation | undefined, timer: ReturnType<typeof setTimeout> | undefined;
      settle = done;
      if (!left || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
      // Die Bewegung läuft im Tempo des Fingers aus.
      const duration = Math.max(170, Math.min(340, (left / Math.max(0.9, Math.abs(speed))) * 1.5));
      if (mark) { mark.style.transition = `translate ${duration}ms cubic-bezier(.22, .8, .3, 1)`; mark.style.setProperty("--drag", turn && target!.tab !== el.dataset.tab ? String(side) : "0"); }
      run = el.animate([{ transform: `translate3d(${from}px, 0, 0)` }, { transform: `translate3d(${goal}px, 0, 0)` }], { duration, easing: "cubic-bezier(.22, .8, .3, 1)", fill: "forwards" });
      run.onfinish = () => settle === done && done();
      // Falls das Gerät das Ende nicht meldet.
      timer = setTimeout(() => settle === done && done(), duration + 120);
    };
    addEventListener("touchstart", start, { passive: true });
    return () => { removeEventListener("touchstart", start); hold(null); };
  }, []);

  return (
    <div className="stage"><div className="pager" ref={box} data-tab={tab}>
      <main key={`${tab}/${sub}`} data-tab={tab} data-dir={dir}>{note}<View tab={tab} sub={sub} /></main>
      {/* Gleicher Aufbau wie oben, damit die Seite beim Umblättern stehen bleibt und nicht neu entsteht. */}
      {peek && <main key={`${peek.tab}/${peek.sub}`} data-tab={peek.tab} data-dir="swipe" data-side={peek.side} inert style={{ top: peek.top, left: `${peek.side * 100}%` }}>{null}<View tab={peek.tab} sub={peek.sub} /></main>}
    </div></div>
  );
}
