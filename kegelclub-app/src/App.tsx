import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canCash, canFine, canMeals, canWrite } from "../shared/logic.ts";
import type { State } from "../shared/types.ts";
import { ApiError, call, getState, isDemo } from "./api.ts";
import { Sheets } from "./sheets.tsx";
import { Initials, LiveLogo } from "./live.tsx";
import { Pager, type Place } from "./swipe.tsx";
import { ClubCtx, Field, Form, Logo, type Ctx, type Sheet } from "./ui.tsx";

const tabs = [
  ["start", "Start", "M4 11 12 4l8 7v9h-5v-6H9v6H4Z"],
  ["kasse", "Kasse", "M4 7h16v12H4ZM4 7l11-3v3M16 13h.01"],
  ["termine", "Termine", "M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4"],
  ["statistik", "Statistik", "M5 20v-7M12 20V4M19 20v-11"],
  ["club", "Club", "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-4 2-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .7 3 2.700 3 6"],
] as const;

function Entrance({ setup, code, onDone }: { setup: boolean; code: string; onDone: (first?: boolean) => void }) {
  const [f, set] = useState({ code, key: "", club: "", name: "" });
  const [error, setError] = useState("");
  const [free, setFree] = useState<{ id: string; name: string }[] | null>(null);
  const [pick, setPick] = useState("");
  const send = async () => {
    try {
      const r = await (setup ? call("POST", "setup", { key: f.key, club: f.club, name: f.name }) : call("POST", "login", { code: f.code }));
      setError("");
      if (r.choose) setFree(r.choose); else onDone(!setup && r.first);
    } catch (e) { setError((e as Error).message); }
  };
  const join = async () => {
    try { await call("POST", "join", { code: f.code, member_id: pick }); onDone(true); }
    catch (e) { setPick(""); await send(); setError((e as Error).message); }
  };
  // Wer über einen Link kommt, muss den Code nicht noch einmal bestätigen.
  useEffect(() => { if (code && !setup) send(); }, []);
  const chosen = free?.find((m) => m.id === pick);
  const face = (m: { id: string; name: string }, size: string) => <Initials size={size} at={free!.indexOf(m)} text={m.name.slice(0, 2)} />;
  if (free) return (
    <main className="entrance">
      <Logo />
      <div className="sheet choose">
        {chosen ? <>
          {face(chosen, "avatar huge")}
          <h1>Bist du {chosen.name}?</h1>
          <p className="hint">Danach ist dieses Profil vergeben. Du bleibst auf diesem Gerät angemeldet.</p>
          <Form onSubmit={join} label="Ja, das bin ich" extra={<button type="button" onClick={() => setPick("")}>Zurück</button>}>{null}</Form>
        </> : <>
          <h1>Wer bist du?</h1>
          {error && <p className="warn" role="alert">{error}</p>}
          {free.length ? <div className="who-grid">{free.map((m) => <button type="button" key={m.id} onClick={() => { setError(""); setPick(m.id); }}>{face(m, "avatar big")}<b>{m.name}</b></button>)}</div>
            : <p>Alle Profile sind schon vergeben. Frag euren Admin nach einem Zugangscode.</p>}
          <p className="hint">Dein Name fehlt? Dann ist er schon vergeben oder du brauchst einen eigenen Code von eurem Admin.</p>
          <button type="button" className="link" onClick={() => { setFree(null); set({ ...f, code: "" }); }}>Ich habe einen eigenen Code</button>
        </>}
      </div>
    </main>
  );
  const input = (k: keyof typeof f, type = "text") => <input id={`in-${k}`} type={type} autoComplete="off" value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} />;
  return (
    <main className="entrance">
      <Logo />
      <div className="sheet">
        <h1>{setup ? "Euren Club einrichten" : "Willkommen im Kegelclub"}</h1>
        <Form onSubmit={send} label={setup ? "Club anlegen" : "Anmelden"} disabled={setup ? !(f.key && f.club.trim() && f.name.trim()) : !f.code.trim()}>
          {setup ? <>
            <Field label="Name des Clubs">{input("club")}</Field>
            <Field label="Dein Name" hint="Dein Clubname. Du wirst Besitzer der App und bekommst alle Rechte.">{input("name")}</Field>
            <Field label="Einrichtungsschlüssel" hint="Das ist der SETUP_KEY, den du beim Veröffentlichen festgelegt hast.">{input("key", "password")}</Field>
          </> : <Field label="Zugangscode" hint="Den Code bekommst du von eurem Admin.">{input("code")}</Field>}
          {error && <p className="warn" role="alert">{error}</p>}
        </Form>
      </div>
    </main>
  );
}

export function App() {
  const invited = useRef(isDemo ? "ENTWURF" : /^#einladung-([\w-]+)$/.exec(location.hash)?.[1] ?? "");
  const [s, setS] = useState<State | null>(null);
  const [auth, setAuth] = useState<{ setup: boolean } | null>(null);
  const [failed, setFailed] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean; undo?: [string, string, unknown] } | null>(null);
  const readTab = () => { const [tab, sub = ""] = location.hash.slice(1).split("/"); return tabs.some((t) => t[0] === tab) ? { tab, sub } : { tab: "start", sub: "" }; };
  const [{ tab, sub, dir }, setTab] = useState(() => ({ ...readTab(), dir: "" }));
  // Tiefer oder nach rechts kommt die Seite von rechts herein, zurück von links.
  const go = (old: { tab: string; sub: string }) => {
    const now = readTab(), at = (t: string) => tabs.findIndex((x) => x[0] === t);
    const way = now.tab === old.tab ? Number(!!now.sub) - Number(!!old.sub) : at(now.tab) - at(old.tab);
    return { ...now, dir: way > 0 ? "in" : way < 0 ? "out" : "" };
  };

  const at = tabs.findIndex((t) => t[0] === tab);
  const shown = useRef<Place>({ tab, sub });
  useLayoutEffect(() => { shown.current = { tab, sub }; document.documentElement.dataset.tab = s ? tab : ""; }, [tab, sub, s]);

  const load = useCallback(async () => {
    try { setS(await getState()); setAuth(null); setFailed(""); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) { setS(null); setSheet(null); setAuth({ setup: e.setup }); }
      else setFailed((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // Der Code soll nicht im Verlauf oder in weitergeleiteten Links stehen bleiben.
    if (invited.current && !isDemo) history.replaceState(null, "", location.pathname);
    load();
    const onHash = () => { const now = readTab(); if (now.tab === shown.current.tab && now.sub === shown.current.sub) return; setTab(go); scrollTo(0, 0); };
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", onShow);
    return () => { removeEventListener("hashchange", onHash); document.removeEventListener("visibilitychange", onShow); };
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo || toast.bad ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const save: Ctx["save"] = async (method, path, body, done, undo) => {
    try {
      await call(method, path, body);
      if (done) setToast({ text: done, undo });
      await load();
      return true;
    } catch (e) {
      setToast({ text: (e as Error).message, bad: true });
      if (e instanceof ApiError && e.status === 401) await load();
      return false;
    }
  };

  // Bleibt gleich, solange sich die Daten nicht ändern: Umblättern zeichnet die Seiten dann nicht neu.
  const ctx = useMemo<Ctx | null>(() => {
    if (!s) return null;
    const me = s.members.find((m) => m.id === s.me)!;
    return { s, me, writer: canWrite(me.role), fines: canFine(s, me), cash: canCash(s, me), meals: canMeals(s, me), admin: me.role === "admin", open: setSheet, save, reload: load };
  }, [s]);

  if (auth) return <Entrance setup={auth.setup} code={invited.current} onDone={async (first) => { await load(); if (first) setSheet({ type: "profile", welcome: true }); }} />;
  if (!s || !ctx) return <main className="entrance"><Logo /><p role="status">{failed || "Wird geladen"}</p>{failed && <button type="button" onClick={load}>Noch einmal versuchen</button>}</main>;

  const message = toast && (
    <div className={toast.bad ? "toast bad" : "toast"} role={toast.bad ? "alert" : "status"}>
      {!toast.bad && <svg className="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M7.5 12.500l3 3 6-6.500" pathLength={1} /></svg>}
      <span>{toast.text}</span>
      {toast.undo && <button type="button" onClick={() => { const [m, p, b] = toast.undo!; setToast(null); save(m, p, b); }}>Rückgängig</button>}
    </div>
  );
  return (
    <ClubCtx.Provider value={ctx}>
      {isDemo && <div className="demo"><span>Beträge und Termine erfunden</span>
        <button type="button" onClick={async () => { await call("POST", "leave", {}); location.hash = "start"; load(); }}>Anderes Profil</button></div>}
      <nav aria-label="Bereiche"><div className="brand"><LiveLogo /></div>{tabs.map(([id, name, d]) => (
        <a key={id} href={`#${id}`} aria-current={tab === id ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{name}</a>
      ))}<i className="mark" aria-hidden="true" style={{ "--at": at } as React.CSSProperties} /></nav>
      <Pager tab={tab} sub={sub} dir={dir} order={tabs.map((t) => t[0])} note={failed && <p className="warn stale" role="alert">{failed}</p>}
        onTurn={(to) => { shown.current = to; setTab({ ...to, dir: "swipe" }); location.hash = to.tab; }} />
      {sheet && <Sheets key={JSON.stringify(sheet)} sheet={sheet} onClose={() => setSheet(null)} />}
      <Toast>{message}</Toast>
    </ClubCtx.Provider>
  );
}

/** Als Popover liegt die Meldung auch über geöffneten Dialogen. */
function Toast({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (children) el.showPopover();
  }, [children]);
  return <div ref={ref} popover="manual" className="toasts">{children}</div>;
}
