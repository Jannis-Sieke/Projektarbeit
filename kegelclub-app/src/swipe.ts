import { useEffect, useRef } from "react";

/** Elemente, die waagerechtes Ziehen selbst brauchen. */
const busy = (el: Element | null) => {
  if (!el || el.closest(".plot, input, select, textarea")) return true;
  for (let e: Element | null = el; e && e.tagName !== "MAIN"; e = e.parentElement)
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  return false;
};

/** Wischen blättert: Die Seite folgt dem Finger und wechselt, wenn man weit oder schnell genug zieht. */
export function useSwipe(neighbours: { left?: string; right?: string }) {
  const to = useRef(neighbours);
  to.current = neighbours;
  useEffect(() => {
    let main: HTMLElement | null = null, x = 0, y = 0, t = 0, dx = 0, locked = false;
    const rest = (from: number) => {
      if (main && from && !matchMedia("(prefers-reduced-motion: reduce)").matches) main.animate([{ translate: `${from}px 0` }, { translate: "0 0" }], { duration: 200, easing: "ease-out" });
      if (main) main.style.translate = "";
      main = null; locked = false; dx = 0;
    };
    const start = (e: TouchEvent) => {
      if (main) rest(dx);
      const p = e.touches[0]!, el = e.target as Element, m = el.closest("main");
      // Der äußerste Rand gehört der Zurück-Geste des Handys.
      if (e.touches.length > 1 || !m?.dataset.tab || p.clientX < 22 || p.clientX > innerWidth - 22 || busy(el)) return;
      main = m; x = p.clientX; y = p.clientY; t = e.timeStamp; dx = 0; locked = false;
    };
    const move = (e: TouchEvent) => {
      if (!main) return;
      if (e.touches.length > 1) return rest(locked ? dx : 0);
      const p = e.touches[0]!, mx = p.clientX - x, my = p.clientY - y;
      if (!locked) {
        if (Math.hypot(mx, my) < 10) return;
        if (Math.abs(mx) < Math.abs(my) * 1.4) { main = null; return; }
        locked = true;
      }
      if (e.cancelable) e.preventDefault();
      // Ohne Nachbarseite gibt die Seite nur ein Stück nach.
      dx = (mx > 0 ? to.current.left : to.current.right) === undefined ? mx * 0.2 : mx;
      main.style.translate = `${dx}px 0`;
    };
    const end = (e: TouchEvent) => {
      if (!main || !locked) { main = null; return; }
      const next = dx > 0 ? to.current.left : to.current.right, fast = Math.abs(dx) / Math.max(1, e.timeStamp - t) > 0.45;
      if (next !== undefined && (Math.abs(dx) > innerWidth * 0.28 || (fast && Math.abs(dx) > 36))) { main = null; locked = false; dx = 0; location.hash = next; } else rest(dx);
    };
    const cancel = () => rest(locked ? dx : 0);
    addEventListener("touchstart", start, { passive: true });
    addEventListener("touchmove", move, { passive: false });
    addEventListener("touchend", end);
    addEventListener("touchcancel", cancel);
    return () => { removeEventListener("touchstart", start); removeEventListener("touchmove", move); removeEventListener("touchend", end); removeEventListener("touchcancel", cancel); };
  }, []);
}
