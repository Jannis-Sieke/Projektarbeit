// Garmin Tagesaktivität: Homescreen-Widget und Dashboard für Scriptable (iOS)
//
// Quelle: Garmin Connect Personal API (nur lesend, nur eigene Daten).
// Der API-Schlüssel wird beim ersten Start abgefragt und liegt danach im
// iOS-Schlüsselbund. Er gehört NICHT in diese Datei.

// Design von Widget und Dashboard: "schwarz" oder "blau"
const DESIGN = "schwarz";

// Kalorien: "aktiv" (ohne Grundumsatz) oder "gesamt"
const KALORIEN = "aktiv";

const API = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const SUMMARY_PATH = "/usersummary-service/usersummary/daily";
const SUMMARY_V2_PATH = "/usersummary-service/v2/dailysummaries"; // Ausweichweg

const KEY_API = "garminWidget.apiKey";
const KEY_TOKEN = "garminWidget.token";
const KEY_CACHE = "garminWidget.cache";
const KEY_DASHBOARD = "garminWidget.dashboard";
const ALL_KEYS = [KEY_API, KEY_TOKEN, KEY_CACHE, KEY_DASHBOARD];

const SLEEP_PATH = "/sleep-service/sleep/dailySleepSummariesByDate";
const HRV_PATH = "/hrv-service/hrv/daily";
const ACTIVITIES_PATH = "/activitylist-service/activities/search/activities";

const TOKEN_MAX_AGE_MS = 22 * 60 * 60 * 1000; // Garmin: höchstens 24 Stunden gültig
// Wunsch an iOS, keine Garantie. iOS erlaubt nur eine begrenzte Zahl pro Tag,
// deshalb nachts seltener: das spart Aktualisierungen für den Tag.
const REFRESH_MINUTES = 5;
const REFRESH_MINUTES_NIGHT = 60; // 0 bis 6 Uhr
const DEFAULT_STEP_GOAL = 10000; // nur falls Garmin kein Ziel liefert

const DESIGNS = {
  schwarz: { card: "#1C1C1E", bgTop: "#1F1F1F", bgBottom: "#0C0C0C", muted: "#A1A1A6", track: "#3A3A3C" },
  blau: { card: "#16243F", bgTop: "#14213A", bgBottom: "#0B1220", muted: "#A9B6CC", track: "#2A3956" },
};
const design = DESIGNS[DESIGN] || DESIGNS.schwarz;

const COLOR = {
  bgTop: new Color(design.bgTop),
  bgBottom: new Color(design.bgBottom),
  text: new Color("#FFFFFF"),
  muted: new Color(design.muted),
  track: new Color(design.track),
  steps: new Color("#3DD6C3"),
  calories: new Color("#FF453A"),
  minutes: new Color("#FFD60A"),
  active: new Color("#7FB2FF"),
};

// ---------- Daten ----------

class GarminError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function readKeychain(key) {
  return Keychain.contains(key) ? Keychain.get(key) : null;
}

function removeKeychain(key) {
  if (Keychain.contains(key)) Keychain.remove(key);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// Lokales Datum als JJJJ-MM-TT, um offset Tage verschoben
function dateString(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function send(method, path, authorization, accept) {
  const req = new Request(API + path);
  req.method = method;
  req.headers = { Accept: accept, Authorization: authorization };
  req.timeoutInterval = 12;
  let body;
  try {
    body = await req.loadString();
  } catch (e) {
    throw new GarminError("Keine Verbindung");
  }
  return { status: req.response.statusCode, body: body || "" };
}

function wait(ms) {
  return new Promise((resolve) => Timer.schedule(ms, false, resolve));
}

// Serverfehler (500 bis 599, z. B. 504) sind meist kurzzeitig: einmal wiederholen
async function sendWithRetry(...args) {
  const res = await send(...args);
  if (res.status < 500) return res;
  await wait(1500);
  return send(...args);
}

async function getToken(forceNew) {
  if (!forceNew) {
    const saved = JSON.parse(readKeychain(KEY_TOKEN) || "null");
    if (saved && Date.now() - saved.issuedAt < TOKEN_MAX_AGE_MS) return saved.value;
  }
  const apiKey = readKeychain(KEY_API);
  if (!apiKey) throw new GarminError("Bitte Skript in Scriptable öffnen");

  const res = await sendWithRetry("POST", TOKEN_PATH, `ApiKey ${apiKey}`, "*/*");
  if (res.status === 401 || res.status === 403) {
    throw new GarminError("Schlüssel ungültig oder abgelaufen", res.status);
  }
  const value = res.body.trim();
  if (res.status < 200 || res.status > 299 || !value) {
    throw new GarminError(
      res.status >= 500
        ? `Garmin-Anmeldung gestört (${res.status})`
        : `Garmin-Anmeldung: Fehler ${res.status}`,
      res.status
    );
  }
  Keychain.set(KEY_TOKEN, JSON.stringify({ value, issuedAt: Date.now() }));
  return value;
}

async function getJSON(path) {
  let res = await sendWithRetry("GET", path, `Bearer ${await getToken(false)}`, "application/json");
  if (res.status === 401) {
    // Token wurde vorzeitig ungültig: genau einmal erneuern
    res = await send("GET", path, `Bearer ${await getToken(true)}`, "application/json");
  }
  if (res.status < 200 || res.status > 299) {
    throw new GarminError(
      res.status >= 500 ? `Garmin-Server gestört (${res.status})` : `Garmin: Fehler ${res.status}`,
      res.status
    );
  }
  if (!res.body.trim()) return {};
  try {
    return JSON.parse(res.body) || {};
  } catch (e) {
    throw new GarminError("Unerwartete Antwort von Garmin");
  }
}

// Zweite Garmin-Abfrage mit denselben Werten, aber ohne aktive Zeit
async function fetchSummaryV2(date) {
  const list = (await getJSON(`${SUMMARY_V2_PATH}?startDate=${date}&endDate=${date}`)).data || [];
  const day = list.find((d) => d.calendarDate === date) || {};
  const steps = (day.movement || {}).steps || {};
  const intensity = day.intensityMinutes || {};
  return {
    totalSteps: steps.value,
    dailyStepGoal: steps.goal,
    totalKilocalories: (day.calories || {}).burnedTotal,
    activeKilocalories: (day.calories || {}).burnedActive,
    moderateIntensityMinutes: intensity.moderate,
    vigorousIntensityMinutes: intensity.vigorous,
    wellnessEndTimeLocal: (day.wellnessChronology || {}).endTimestampLocal,
  };
}

async function fetchSummary(date) {
  await getToken(false); // Anmeldefehler sofort melden, dort hilft kein Ausweichen
  try {
    return await getJSON(`${SUMMARY_PATH}?calendarDate=${date}`);
  } catch (e) {
    if (!(e.status >= 500)) throw e;
    return fetchSummaryV2(date);
  }
}

// Summe, die null bleibt, wenn Garmin keinen der Werte liefert
function sum(...values) {
  const known = values.filter((v) => typeof v === "number");
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

function toMetrics(raw, date) {
  const { moderateIntensityMinutes: moderate, vigorousIntensityMinutes: vigorous } = raw;
  const time = /T(\d\d:\d\d)/.exec(raw.wellnessEndTimeLocal || "");
  return {
    date,
    steps: sum(raw.totalSteps),
    stepGoal: raw.dailyStepGoal > 0 ? raw.dailyStepGoal : DEFAULT_STEP_GOAL,
    calories: sum(raw.totalKilocalories),
    activeCalories: sum(raw.activeKilocalories),
    // Garmin zählt intensive Minuten doppelt
    minutes: sum(moderate, typeof vigorous === "number" ? vigorous * 2 : null),
    activeSeconds: sum(raw.activeSeconds, raw.highlyActiveSeconds),
    asOf: time ? time[1] : null,
  };
}

// Liefert { metrics, error }. Bei Fehlern: letzter Stand von HEUTE, nie von gestern.
async function loadMetrics() {
  const date = dateString();
  try {
    const metrics = toMetrics(await fetchSummary(date), date);
    Keychain.set(KEY_CACHE, JSON.stringify(metrics));
    return { metrics, error: null };
  } catch (e) {
    let cached = null;
    try {
      cached = JSON.parse(readKeychain(KEY_CACHE) || "null");
    } catch (ignored) {}
    const metrics = cached && cached.date === date ? cached : null;
    return { metrics, error: e.message || "Unbekannter Fehler", status: e.status };
  }
}

// ---------- Daten für das Dashboard ----------

// Garmin liefert Listen teils direkt, teils in einem Objekt verpackt
function listFrom(raw) {
  if (Array.isArray(raw)) return raw;
  return Object.values(raw || {}).find(Array.isArray) || [];
}

// Erster echter Zahlenwert, sonst null
function num(...values) {
  const v = values.find((x) => typeof x === "number" && isFinite(x));
  return v === undefined ? null : v;
}

// Einträge kamen an, aber kein einziger war lesbar: melden statt "keine Daten" zeigen
function readable(list, parsed) {
  if (list.length && !parsed.length) throw new GarminError("Unbekanntes Format, bitte Diagnose nutzen");
  return parsed;
}

const byDate = (a, b) => (a.date < b.date ? -1 : 1);

async function fetchSteps() {
  const list = listFrom(await getJSON(`${SUMMARY_V2_PATH}?startDate=${dateString(-6)}&endDate=${dateString()}`));
  const days = list.map((d) => {
    const steps = (d.movement || {}).steps || {};
    return { date: d.calendarDate, steps: num(steps.value), goal: num(steps.goal) };
  });
  return readable(list, days.filter((d) => d.date && d.steps !== null)).sort(byDate);
}

async function fetchSleep() {
  const list = listFrom(await getJSON(`${SLEEP_PATH}?startDate=${dateString(-27)}&endDate=${dateString()}`));
  const nights = list.map((entry) => {
    const s = entry.dailySleepDTO || entry;
    const overall = (s.sleepScores || {}).overall;
    const deep = num(s.deepSleepSeconds);
    const light = num(s.lightSleepSeconds);
    const rem = num(s.remSleepSeconds);
    return {
      date: s.calendarDate,
      total: num(s.sleepTimeSeconds, sum(deep, light, rem)),
      deep,
      light,
      rem,
      awake: num(s.awakeSleepSeconds),
      score: num((overall || {}).value, overall, s.overallSleepScore, s.sleepScore),
    };
  });
  return readable(list, nights.filter((n) => n.date && n.total > 0)).sort(byDate);
}

async function fetchHrv() {
  const list = listFrom(await getJSON(`${HRV_PATH}/${dateString(-27)}/${dateString()}`));
  const nights = list.map((h) => ({
    date: h.calendarDate,
    value: num(h.lastNightAvg),
    week: num(h.weeklyAvg),
    low: num((h.baseline || {}).balancedLow),
    high: num((h.baseline || {}).balancedUpper),
    status: h.status || null,
  }));
  // Nächte ohne Messwert sind normal und kein Formatfehler
  if (!list.some((h) => "lastNightAvg" in h)) return readable(list, []);
  return nights.filter((n) => n.date && n.value !== null).sort(byDate);
}

// Montag der laufenden Woche, als Abstand zu heute in Tagen
function mondayOffset() {
  return -((new Date().getDay() + 6) % 7);
}

async function fetchWorkouts() {
  const start = dateString(mondayOffset() - 21);
  const size = 20;
  const list = [];
  for (let page = 0; page < 10; page++) {
    const part = listFrom(
      await getJSON(
        `${ACTIVITIES_PATH}?start=${page * size}&limit=${size}&startDate=${start}&endDate=${dateString()}`
      )
    );
    list.push(...part);
    if (part.length < size) break;
  }
  const workouts = list.map((a) => ({
    start: String(a.startTimeLocal || "").replace(" ", "T").slice(0, 16),
    name: a.activityName || null,
    type: (a.activityType || {}).typeKey || (typeof a.activityType === "string" ? a.activityType : null),
    seconds: num(a.duration),
    meters: num(a.distance),
    hr: num(a.averageHR),
    calories: num(a.calories),
  }));
  return readable(list, workouts.filter((w) => w.start && w.seconds !== null)).sort((a, b) =>
    a.start < b.start ? 1 : -1
  );
}

async function fetchToday() {
  const { metrics, error, status } = await loadMetrics();
  if (error) throw new GarminError(error, status);
  return metrics;
}

const SECTIONS = {
  today: fetchToday,
  steps: fetchSteps,
  sleep: fetchSleep,
  hrv: fetchHrv,
  workouts: fetchWorkouts,
};

function savedDashboard() {
  try {
    return JSON.parse(readKeychain(KEY_DASHBOARD) || "{}") || {};
  } catch (e) {
    return {};
  }
}

// Jeder Bereich lädt für sich. Fällt einer aus, bleibt sein letzter Stand mit Hinweis stehen.
async function loadDashboard() {
  const old = savedDashboard();
  const next = {};
  try {
    await getToken(false); // einmal vorab, damit nicht jeder Bereich eigens anmeldet
  } catch (e) {
    Object.keys(SECTIONS).forEach((k) => (next[k] = { ...old[k], error: e.message }));
    return { sections: next, keyProblem: e.status === 401 || e.status === 403 };
  }
  await Promise.all(
    Object.entries(SECTIONS).map(async ([k, fetchSection]) => {
      try {
        next[k] = { data: await fetchSection(), at: Date.now() };
      } catch (e) {
        next[k] = { ...old[k], error: e.message || "Unbekannter Fehler" };
      }
    })
  );
  const save = {};
  Object.keys(next).forEach((k) => {
    if (next[k].data) save[k] = { data: next[k].data, at: next[k].at };
  });
  Keychain.set(KEY_DASHBOARD, JSON.stringify(save));
  return { sections: next, keyProblem: false };
}

// Nur Feldnamen und Datentypen, keine Messwerte
function shape(value, depth = 0) {
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1)] : [];
  if (value === null || typeof value !== "object") return value === null ? "null" : typeof value;
  if (depth > 4) return "object";
  const out = {};
  Object.keys(value).forEach((k) => (out[/^\d/.test(k) ? "<Wert>" : k] = shape(value[k], depth + 1)));
  return out;
}

async function diagnose() {
  const today = dateString();
  const paths = {
    Schritte: `${SUMMARY_V2_PATH}?startDate=${dateString(-1)}&endDate=${today}`,
    Schlaf: `${SLEEP_PATH}?startDate=${dateString(-6)}&endDate=${today}`,
    HRV: `${HRV_PATH}/${dateString(-6)}/${today}`,
    Workouts: `${ACTIVITIES_PATH}?start=0&limit=1`,
  };
  const report = {};
  for (const [name, path] of Object.entries(paths)) {
    try {
      report[name] = shape(await getJSON(path));
    } catch (e) {
      report[name] = e.message;
    }
  }
  Pasteboard.copyString(JSON.stringify(report, null, 1));
  const a = new Alert();
  a.title = "Diagnose kopiert";
  a.message = "In der Zwischenablage liegen nur Feldnamen und Fehlermeldungen, keine Messwerte und kein Schlüssel.";
  a.addAction("OK");
  await a.presentAlert();
}

// ---------- Anzeige im Widget ----------

function formatNumber(n) {
  if (n === null) return "–";
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatDuration(seconds) {
  if (seconds === null) return "–";
  const min = Math.floor(seconds / 60);
  return `${Math.floor(min / 60)}:${pad(min % 60)}`;
}

function addText(stack, value, font, color) {
  const t = stack.addText(value);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

function addSymbol(stack, name, color, size) {
  const symbol = SFSymbol.named(name) || SFSymbol.named("clock.fill"); // falls iOS das Symbol nicht kennt
  if (!symbol) return;
  symbol.applyFont(Font.semiboldSystemFont(size));
  const img = stack.addImage(symbol.image);
  img.imageSize = new Size(size + 2, size + 2);
  img.tintColor = color;
}

function ringImage(progress, size, line) {
  const scale = 3;
  const px = size * scale;
  const ctx = new DrawContext();
  ctx.size = new Size(px, px);
  ctx.opaque = false;
  ctx.respectScreenScale = false;

  const w = line * scale;
  const r = (px - w) / 2;
  ctx.setStrokeColor(COLOR.track);
  ctx.setLineWidth(w);
  ctx.strokeEllipse(new Rect(w / 2, w / 2, 2 * r, 2 * r));

  // Bogen aus dicht gesetzten Punkten, damit die Enden rund sind
  const p = Math.max(0, Math.min(1, progress));
  const steps = Math.ceil(p * 360);
  ctx.setFillColor(COLOR.steps);
  for (let i = 0; i <= steps && p > 0; i++) {
    const a = (i / steps) * p * 2 * Math.PI - Math.PI / 2;
    const x = px / 2 + r * Math.cos(a);
    const y = px / 2 + r * Math.sin(a);
    ctx.fillEllipse(new Rect(x - w / 2, y - w / 2, w, w));
  }
  return ctx.getImage();
}

function addRing(parent, m, size) {
  const line = Math.round(size * 0.09);
  const ring = parent.addStack();
  ring.size = new Size(size, size);
  ring.backgroundImage = ringImage((m.steps || 0) / m.stepGoal, size, line);
  ring.layoutVertically();
  ring.setPadding(0, line + 6, 0, line + 6);
  ring.addSpacer();
  const center = (draw) => {
    const row = ring.addStack();
    row.addSpacer();
    draw(row);
    row.addSpacer();
  };
  center((row) => addSymbol(row, "figure.walk", COLOR.steps, Math.round(size * 0.13)));
  center((row) =>
    addText(row, formatNumber(m.steps), Font.boldRoundedSystemFont(Math.round(size * 0.2)), COLOR.text)
  );
  center((row) => addText(row, "Schritte", Font.systemFont(Math.round(size * 0.1)), COLOR.muted));
  ring.addSpacer();
}

function rowsFor(m) {
  const total = KALORIEN === "gesamt";
  const calories = (total ? m.calories : m.activeCalories) ?? null;
  return [
    { icon: "flame.fill", color: COLOR.calories, label: total ? "Kalorien" : "Aktivkalorien", value: formatNumber(calories), unit: "kcal" },
    { icon: "stopwatch.fill", color: COLOR.minutes, label: "Training", value: formatNumber(m.minutes), unit: "Min" },
    // Garmin liefert keine Stehstunden, die aktive Zeit kommt dem am nächsten
    { icon: "figure.stand", color: COLOR.active, label: "Aktive Zeit", value: formatDuration(m.activeSeconds ?? null), unit: "Std" },
  ];
}

function addMetric(parent, r, valueSize, withLabel) {
  const row = parent.addStack();
  row.centerAlignContent();
  addSymbol(row, r.icon, r.color, Math.round(valueSize * 0.8));
  row.addSpacer(7);
  if (withLabel) {
    addText(row, r.label, Font.systemFont(13), COLOR.muted);
    row.addSpacer();
  }
  addText(row, r.value, Font.boldRoundedSystemFont(valueSize), COLOR.text);
  row.addSpacer(3);
  addText(row, r.unit, Font.systemFont(11), COLOR.muted);
  if (!withLabel) row.addSpacer();
}

function statusText(m, error) {
  const asOf = m.asOf ? `Stand ${m.asOf}` : null;
  return error ? [asOf, error].filter(Boolean).join(" · ") : asOf;
}

function buildSmall(w, m, error) {
  const head = w.addStack();
  head.centerAlignContent();
  addSymbol(head, "figure.walk", COLOR.steps, 13);
  head.addSpacer(5);
  addText(head, "Schritte", Font.systemFont(12), COLOR.muted);
  head.addSpacer();
  if (error) addSymbol(head, "exclamationmark.triangle.fill", COLOR.calories, 11);

  addText(w, formatNumber(m.steps), Font.boldRoundedSystemFont(28), COLOR.text);
  w.addSpacer(4);

  const width = 126;
  const track = w.addStack();
  track.size = new Size(width, 6);
  track.cornerRadius = 3;
  track.backgroundColor = COLOR.track;
  const share = Math.max(0, Math.min(1, (m.steps || 0) / m.stepGoal));
  if (share > 0) {
    const fill = track.addStack();
    fill.size = new Size(Math.max(6, width * share), 6);
    fill.cornerRadius = 3;
    fill.backgroundColor = COLOR.steps;
  }
  if (share < 1) track.addSpacer();

  w.addSpacer();
  rowsFor(m).forEach((r, i) => {
    if (i) w.addSpacer(3);
    addMetric(w, r, 14, false);
  });
}

function buildWide(w, m, error, large) {
  const body = w.addStack();
  body.centerAlignContent();
  if (large) {
    body.addSpacer();
    addRing(body, m, 160);
    body.addSpacer();
    w.addSpacer(18);
  } else {
    addRing(body, m, 112);
    body.addSpacer(18);
  }

  let list = w;
  if (!large) {
    list = body.addStack();
    list.layoutVertically();
  }
  rowsFor(m).forEach((r, i) => {
    if (i) list.addSpacer(large ? 14 : 9);
    addMetric(list, r, large ? 20 : 17, true);
  });

  const status = statusText(m, error);
  if (status) {
    list.addSpacer(large ? 14 : 8);
    addText(list, status, Font.systemFont(10), COLOR.muted);
  }
}

function buildWidget(result, family) {
  const w = new ListWidget();
  const bg = new LinearGradient();
  bg.colors = [COLOR.bgTop, COLOR.bgBottom];
  bg.locations = [0, 1];
  w.backgroundGradient = bg;
  w.setPadding(14, 16, 14, 16);
  const minutes = new Date().getHours() < 6 ? REFRESH_MINUTES_NIGHT : REFRESH_MINUTES;
  w.refreshAfterDate = new Date(Date.now() + minutes * 60 * 1000);
  w.url = URLScheme.forRunningScript(); // Antippen öffnet das Dashboard

  const { metrics, error } = result;
  if (!metrics) {
    w.addSpacer();
    addText(w, "Garmin", Font.boldRoundedSystemFont(17), COLOR.text);
    w.addSpacer(4);
    const t = addText(w, error, Font.systemFont(13), COLOR.muted);
    t.lineLimit = 4;
    w.addSpacer();
    return w;
  }
  w.addSpacer();
  if (family === "small") buildSmall(w, metrics, error);
  else buildWide(w, metrics, error, family !== "medium");
  w.addSpacer();
  return w;
}

// ---------- Dashboard ----------

// JSON sicher in ein <script> einbetten
function embed(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const PAGE_CSS = `
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{background:var(--bottom)}
body{position:relative;isolation:isolate;margin:0;min-height:100vh;color:#fff;background:linear-gradient(var(--top),var(--bottom)) fixed;--c:61 214 195;--muted:rgba(255,255,255,.78);--track:rgba(255,255,255,.18);
  font:16px/1.4 ui-rounded,-apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%}
/* oben Platz für die schwebenden Knöpfe von Scriptable, safe-area-inset-top enthält sie bereits */
main{max-width:560px;margin:auto;padding:max(93px,calc(env(safe-area-inset-top) - 8px)) 16px calc(116px + env(safe-area-inset-bottom))}
header{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:14px}
#state{flex:1}
header button{width:44px;height:44px;border:0;border-radius:22px;background:rgba(255,255,255,.12);color:#fff;padding:0;box-shadow:0 4px 14px rgba(0,0,0,.2)}
svg.icon{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;vertical-align:middle}
h1{font-size:30px;font-weight:800;line-height:1.2;margin:8px 0 20px;letter-spacing:-.02em;text-wrap:balance}
/* Farbflächen hinter dem Glas: ohne sie wäre die Unschärfe nicht zu sehen */
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:
  radial-gradient(75% 38% at 92% 4%,rgb(var(--c)/.46),transparent),
  radial-gradient(70% 36% at 0 34%,rgb(var(--c2)/.6),transparent),
  radial-gradient(75% 36% at 100% 66%,rgb(var(--c3)/.55),transparent),
  radial-gradient(80% 34% at 10% 100%,rgb(var(--c)/.5),transparent)}
body.teal{--c2:64 110 255;--c3:190 70 220}body.violet{--c2:255 80 150;--c3:50 120 255}body.yellow{--c2:255 100 60;--c3:30 170 200}
/* Nachbildung von Liquid Glass: Unschärfe, Glanz und Lichtkante. Das Original gibt es nur für native Apps. */
.card,nav,header button{position:relative;-webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7)}
.card::after,nav::after,header button::after{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.2px;pointer-events:none;
  background:linear-gradient(145deg,rgba(255,255,255,.75),rgba(255,255,255,.12) 32%,rgba(255,255,255,.06) 65%,rgba(255,255,255,.45));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;
  mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
h1 em{font-style:normal;color:rgb(var(--c))}
.teal{--c:61 214 195}.red{--c:255 69 58}.yellow{--c:255 214 10}.blue{--c:127 178 255}
.violet{--c:168 150 255}.pink{--c:255 107 157}.cyan{--c:76 201 240}.green{--c:92 220 120}.orange{--c:255 159 67}
.card{background:linear-gradient(165deg,rgba(255,255,255,.13),rgba(255,255,255,.02) 45%),rgba(12,12,18,.42);
  border-radius:30px;padding:18px;margin-bottom:12px;box-shadow:0 10px 30px rgba(0,0,0,.22),inset 0 1px 12px rgba(255,255,255,.07)}
.tile{background:linear-gradient(165deg,rgba(255,255,255,.16),rgba(255,255,255,0) 45%),linear-gradient(150deg,rgb(var(--c)/.42),rgb(var(--c)/.2)),rgba(12,12,18,.4)}
.tile .note,.tile .big small{color:rgba(255,255,255,.82)}
.card h2{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;margin:0}
.badge{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:12px;background:rgb(var(--c));color:#101214}
.badge svg.icon{width:20px;height:20px;stroke-width:2.2}
.tile .big{margin-top:12px}
.hero{display:flex;align-items:center;gap:18px}
.hero>div:last-child{min-width:0}
.ring{position:relative;flex:none}
.ring svg{display:block;transform:rotate(-90deg)}
.ring div{position:absolute;inset:0;display:grid;place-content:center;text-align:center;font-weight:700;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.ring small{display:block;font-size:13px;font-weight:400;letter-spacing:0;color:rgba(255,255,255,.82)}
.anim .card{animation:rise .45s both cubic-bezier(.2,.8,.2,1)}
.anim .card:nth-of-type(2){animation-delay:.05s}.anim .card:nth-of-type(n+3){animation-delay:.1s}
.anim .ring .value{animation:sweep .9s .1s both cubic-bezier(.2,.8,.2,1)}
.anim .marks{animation:grow .6s .1s both cubic-bezier(.2,.8,.2,1);transform-origin:0 128px}
@keyframes rise{from{transform:translateY(18px) scale(.98)}}
@keyframes sweep{from{stroke-dashoffset:100}}
@keyframes grow{from{transform:scaleY(0)}}
@media (prefers-reduced-motion:reduce){.anim *{animation:none!important}}
.big{font-size:38px;font-weight:700;letter-spacing:-.03em;line-height:1.15;font-variant-numeric:tabular-nums}
.big small{font-size:16px;font-weight:400;letter-spacing:0;color:var(--muted)}
.note{color:var(--muted);font-size:14px;margin:4px 0 0}
.warn{background:rgba(12,12,18,.6);border:1px solid #ffb547;border-radius:12px;padding:8px 12px;font-size:14px;margin:0 0 12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.chart{display:block;width:100%;margin-top:8px;touch-action:pan-y}
.chart text{fill:var(--muted);font-size:11px}
.hit{fill:transparent}.hit.on{fill:rgba(255,255,255,.09)}
.read{font-size:14px;min-height:20px;margin:12px 0 0;font-variant-numeric:tabular-nums}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;color:var(--muted);margin-top:8px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px}
details{margin-top:8px;font-size:14px}
summary{color:var(--muted);padding:10px 0;cursor:pointer}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:6px 0 6px 6px;border-top:1px solid var(--track);font-weight:400}
th{color:var(--muted);font-size:13px}
th:first-child,td:first-child{text-align:left;padding-left:0}
.item{display:flex;gap:12px;padding:12px 0;border-top:1px solid var(--track)}
h2+.item{border-top:0}
.item .badge{width:40px;height:40px;border-radius:14px;align-self:center}
.item span.badge{display:grid;color:#101214}
.item .badge+div{flex:1;min-width:0;overflow-wrap:anywhere}
.item div:last-child{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.item span{display:block;color:var(--muted);font-size:14px}
nav{position:fixed;left:16px;right:16px;bottom:calc(10px + env(safe-area-inset-bottom));max-width:440px;margin:auto;display:flex;gap:4px;padding:6px;
  border-radius:32px;background:linear-gradient(rgba(255,255,255,.12),rgba(255,255,255,.03)),rgba(16,16,22,.5);box-shadow:0 10px 30px rgba(0,0,0,.4)}
nav button{flex:1;min-height:52px;border:0;border-radius:26px;background:none;color:#f0f0f4;font:inherit;font-size:12px}
nav button[aria-selected=true]{background:linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,0) 60%),rgb(var(--c));color:#101214;font-weight:700}
nav svg.icon{display:block;margin:0 auto 2px}
button:focus-visible,summary:focus-visible{outline:2px solid #fff;outline-offset:-2px;border-radius:8px}
`;

// Läuft in der WebView, nicht in Scriptable: hier gibt es nur Browser-Funktionen
function dashboardPage(state) {
  const TABS = {
    today: ["Heute", "teal", '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
    health: ["Gesundheit", "violet", '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>'],
    workouts: ["Workouts", "yellow", '<path d="M3 12h4l3-8 4 16 3-8h4"/>'],
  };
  const ICONS = {
    steps: '<path d="M4 16v-4c0-3 1-6 3.5-6S11 8 11 10s-1 3-1 6zM4 19h6M14 13c0-2-1-3-1-5s1-4 3.5-4S20 7 20 10v3zM14 16h6"/>',
    flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2.5-5 .5 2 1.5 2.5 2.5 2.5C12 9 10.5 6 12 3z"/>',
    timer: '<circle cx="12" cy="14" r="7"/><path d="M12 14v-4M10 3h4M18 6l1.5 1.5"/>',
    stand: '<circle cx="12" cy="4.5" r="1.8"/><path d="M8 10h8M12 10v5M12 15l-2.5 6M12 15l2.5 6"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
    heart: '<path d="M12 20S4 15 4 9.5A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 8 2C20 15 12 20 12 20z"/>',
    route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>',
    bars: '<path d="M5 20v-6M12 20V5M19 20V10"/>',
    run: '<circle cx="15" cy="4.5" r="1.8"/><path d="M6 10l4-2.5 4 1.5-2.5 5 3.5 2.5V21M11.5 14L9 17H5M14 9l2 3h3"/>',
    bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7H6M14 6h2"/>',
    swim: '<path d="M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0M6 11l5-4 5 4"/><circle cx="18" cy="7" r="1.8"/>',
    lift: '<path d="M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10"/>',
  };
  // Farbe und Symbol je Sportart, damit sie überall gleich aussehen
  const sportLook = (type) => {
    const t = type || "";
    if (/swim/.test(t)) return ["cyan", "swim"];
    if (/cycl|bik|ride/.test(t)) return ["orange", "bike"];
    if (/strength|hiit|cardio/.test(t)) return ["pink", "lift"];
    if (/run/.test(t)) return ["green", "run"];
    if (/walk|hik/.test(t)) return ["teal", "steps"];
    return ["violet", "timer"];
  };
  const STAGES = [["deep", "Tief", "#3987e5"], ["light", "Leicht", "#199e70"], ["rem", "REM", "#9085e9"]];
  const HRV_STATUS = { BALANCED: "ausgeglichen", UNBALANCED: "unausgeglichen", LOW: "niedrig", POOR: "schlecht" };
  const SPORTS = {
    running: "Laufen", trail_running: "Trailrunning", treadmill_running: "Laufband", cycling: "Radfahren",
    road_biking: "Rennrad", mountain_biking: "Mountainbike", gravel_cycling: "Gravel", indoor_cycling: "Indoor-Rad",
    virtual_ride: "Virtuelles Radfahren", lap_swimming: "Bahnschwimmen", open_water_swimming: "Freiwasser",
    strength_training: "Krafttraining", walking: "Gehen", hiking: "Wandern", yoga: "Yoga", pilates: "Pilates",
    indoor_cardio: "Cardio", hiit: "HIIT", elliptical: "Crosstrainer", indoor_rowing: "Rudern",
  };
  let tab = "today";
  let charts = [];
  let animate = true;

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const n = (v, digits = 0) =>
    v === null || v === undefined
      ? "–"
      : v.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const hm = (s) => {
    if (s === null || s === undefined) return "–";
    const min = Math.round(s / 60);
    return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
  };
  const icon = (path) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  const badge = (name) => `<span class="badge">${icon(ICONS[name])}</span>`;
  const head = (name, title) => `<h2>${badge(name)}${title}</h2>`;
  const tile = (color, name, title, value, note) =>
    `<section class="card tile ${color}">${head(name, title)}<div class="big">${value}</div><p class="note">${note}</p></section>`;
  // Ring mit pathLength 100, der Anteil ist damit direkt die Strichlänge
  function ring(size, line, share, inner) {
    const r = (size - line) / 2;
    const circle = `cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${line}"`;
    return `<div class="ring"><svg width="${size}" height="${size}" aria-hidden="true"><circle ${circle} stroke="rgba(255,255,255,.16)"/>${
      share > 0 ? `<circle class="value" ${circle} stroke="rgb(var(--c))" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100, share)} 100"/>` : ""
    }</svg><div>${inner}</div></div>`;
  }
  const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
  // Mittags, damit die Zeitumstellung keinen Tag verschiebt
  const day = (s) => new Date(`${s.slice(0, 10)}T12:00:00`);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const shift = (s, k) => {
    const d = day(s);
    d.setDate(d.getDate() + k);
    return iso(d);
  };
  const short = (s) => day(s).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" });
  const long = (s) => day(s).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  const weekday = (s) => day(s).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "");
  const lastDays = (k) => Array.from({ length: k }, (_, i) => shift(state.today, i - k + 1));

  function section(key) {
    const s = state.sections[key] || {};
    // Tageswerte von gestern nie als heutige zeigen
    if (key === "today" && s.data && s.data.date !== state.today) return { error: s.error };
    return s;
  }
  const items = (key) => section(key).data || [];

  function warning(...keys) {
    const errors = [...new Set(keys.map((k) => section(k).error).filter(Boolean))];
    if (!errors.length) return "";
    const old = keys.some((k) => section(k).error && section(k).data);
    return `<p class="warn">${esc(errors.join(" · "))}${old ? ". Du siehst teils ältere Werte." : ""}</p>`;
  }
  const empty = (title, key, color, name) =>
    `<section class="card ${color}">${head(name, title)}<p class="note">${
      section(key).error ? "Konnte nicht geladen werden." : state.loading ? "Wird geladen …" : "Garmin liefert hierzu keine Daten."
    }</p></section>`;
  const table = (head, rows) =>
    `<details><summary>Werte als Tabelle</summary><table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows
      .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
      .join("")}</table></details>`;

  // Rahmen für alle Diagramme: slots Spalten, antippen zeigt den Wert in der Zeile darüber
  const W = 340, H = 150, LEFT = 30, TOP = 10, BOTTOM = 128;
  function chart(label, slots, max, min, ticks, draw, xLabel, readout, start) {
    const step = (W - LEFT) / slots;
    const x = (i) => LEFT + step * (i + 0.5);
    const y = (v) => BOTTOM - ((v - min) / (max - min)) * (BOTTOM - TOP);
    const id = charts.push(readout) - 1;
    const grid = ticks
      .map(([v, t]) => `<line x1="${LEFT}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--track)"/><text x="0" y="${y(v) + 4}">${t}</text>`)
      .join("");
    let labels = "", hits = "";
    for (let i = 0; i < slots; i++) {
      const edge = i === slots - 1 && slots > 7; // schmale letzte Spalte: rechtsbündig statt abgeschnitten
      labels += `<text x="${edge ? W : x(i)}" y="${H - 4}" text-anchor="${edge ? "end" : "middle"}">${xLabel(i)}</text>`;
      hits += `<rect class="hit${i === start ? " on" : ""}" data-chart="${id}" data-i="${i}" x="${LEFT + step * i}" y="0" width="${step}" height="${BOTTOM}"/>`;
    }
    return `<p class="read" id="read${id}" aria-live="polite">${readout(start)}</p>
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${grid}<g class="marks">${draw(x, y, step)}</g>${labels}${hits}</svg>`;
  }
  // Balken mit runder Oberkante, unten gerade
  function bar(cx, w, top, bottom, color, round = true) {
    const h = bottom - top;
    if (h <= 0) return "";
    const r = round ? Math.min(4, h, w / 2) : 0;
    return `<path fill="${color}" d="M${cx - w / 2} ${bottom}V${top + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${bottom}z"/>`;
  }

  function todayView() {
    const m = section("today").data;
    const days = items("steps");
    let html = "";
    let title = state.loading ? "Dein Tag wird geladen." : "Noch keine Werte für heute.";
    if (m) {
      const left = m.stepGoal - (m.steps || 0);
      if (m.steps !== null) {
        title = left > 0 ? `Noch *${n(left)}* Schritte bis zum Ziel.` : "Schrittziel *erreicht*.";
      }
      const share = ((m.steps || 0) / m.stepGoal) * 100;
      html += `<section class="card tile teal hero">${ring(148, 16, share, `<span style="font-size:32px;line-height:1.1">${n(m.steps)}</span><small>Schritte</small>`)}
        <div><div class="big">${n(Math.floor(share))} <small>%</small></div><p class="note">Ziel ${n(m.stepGoal)}</p>${m.asOf ? `<p class="note">Stand ${esc(m.asOf)} Uhr</p>` : ""}</div></section>
        <div class="pair">${tile("red", "flame", "Aktiv", `${n(m.activeCalories)} <small>kcal</small>`, `gesamt ${n(m.calories)}`)}
        ${tile("yellow", "timer", "Training", `${n(m.minutes)} <small>Min</small>`, "intensiv zählt 2x")}</div>
        ${tile("blue", "stand", "Aktive Zeit", `${hm(m.activeSeconds)} <small>Std</small>`, "Zeit in Bewegung. Stehstunden misst Garmin nicht.")}`;
    } else html += empty("Schritte", "today", "teal", "steps");

    if (days.length) {
      const dates = lastDays(7);
      const at = dates.map((d) => days.find((x) => x.date === d));
      const top = Math.max(5000, ...at.map((d) => (d ? Math.max(d.steps, d.goal || 0) : 0)));
      const step = top > 20000 ? 10000 : 5000;
      const max = Math.ceil(top / step) * step;
      const ticks = [];
      for (let v = 0; v <= max; v += step) ticks.push([v, v ? `${v / 1000}k` : "0"]);
      html += `<section class="card teal">${head("bars", "Schritte, letzte 7 Tage")}${chart(
        "Schritte pro Tag, letzte 7 Tage", 7, max, 0, ticks,
        (x, y) => at.map((d, i) => d ? bar(x(i), 22, y(d.steps), BOTTOM, "rgb(var(--c))") +
          (d.goal ? `<line x1="${x(i) - 16}" x2="${x(i) + 16}" y1="${y(d.goal)}" y2="${y(d.goal)}" stroke="#fff" stroke-width="2"/>` : "") : "").join(""),
        (i) => weekday(dates[i]),
        (i) => `${long(dates[i])}: ${at[i] ? `${n(at[i].steps)} Schritte${at[i].goal ? `, Ziel ${n(at[i].goal)}` : ""}` : "keine Daten"}`,
        6
      )}<p class="note">Weiße Linie: dein Tagesziel</p>${table(["Tag", "Schritte", "Ziel"], days.map((d) => [long(d.date), n(d.steps), n(d.goal)]).reverse())}</section>`;
    } else html += empty("Schritte, letzte 7 Tage", "steps", "teal", "bars");
    return [title, warning("today", "steps") + html];
  }

  function healthView() {
    const sleep = items("sleep");
    const hrv = items("hrv");
    let html = "";
    let title = state.loading ? "Deine Nächte werden geladen." : "Keine Schlafdaten gefunden.";
    if (sleep.length) {
      const last = sleep[sleep.length - 1];
      const when = last.date === state.today ? "Letzte Nacht" : `Nacht auf ${long(last.date)}`;
      title = `${when}: *${hm(last.total)}* Stunden Schlaf.`;
      const week = sleep.filter((s) => s.date >= shift(state.today, -6));
      const dates = lastDays(14);
      const at = dates.map((d) => sleep.find((s) => s.date === d));
      const max = Math.max(8, Math.ceil(Math.max(0, ...at.map((s) => (s ? s.total : 0))) / 7200) * 2);
      const ticks = [];
      for (let v = 0; v <= max; v += 4) ticks.push([v, `${v} h`]);
      const start = Math.max(0, dates.indexOf(last.date));
      html += `<section class="card tile violet hero">${ring(124, 14, last.score || 0, `<span style="font-size:36px;line-height:1.1">${n(last.score)}</span><small>von 100</small>`)}
        <div>${head("moon", "Schlafwert")}<p class="note">${last.date === state.today ? "Letzte Nacht" : long(last.date)}</p>
        <p class="note">Ø 7 Tage: ${hm(mean(week.map((s) => s.total)))} Std<br>aus ${week.length} ${week.length === 1 ? "Nacht" : "Nächten"}</p></div></section>
        <section class="card violet">${head("bars", "Schlaf, letzte 14 Nächte")}${chart(
          "Schlafdauer nach Phasen, letzte 14 Nächte", 14, max, 0, ticks,
          (x, y) => at.map((s, i) => {
            if (!s) return "";
            const parts = STAGES.filter(([k]) => s[k] > 0);
            if (!parts.length) return bar(x(i), 14, y(s.total / 3600), BOTTOM, "#8e8e93");
            let base = 0;
            return parts.map(([k, , color], p) => {
              const bottom = y(base / 3600) - (p ? 2 : 0);
              base += s[k];
              return bar(x(i), 14, y(base / 3600), bottom, color, p === parts.length - 1);
            }).join("");
          }).join(""),
          (i) => (i % 3 === 1 ? short(dates[i]) : ""),
          (i) => {
            const s = at[i];
            if (!s) return `${long(dates[i])}: keine Daten`;
            const stages = STAGES.filter(([k]) => s[k] !== null).map(([k, name]) => `${name} ${hm(s[k])}`).join(", ");
            return `${long(dates[i])}: ${hm(s.total)} Std${stages ? `<br>${stages}` : ""}`;
          },
          start
        )}<div class="legend">${STAGES.map(([, name, color]) => `<span><i style="background:${color}"></i>${name}</span>`).join("")}</div>
        ${table(["Nacht", "Gesamt", "Tief", "Leicht", "REM", "Wert"], sleep.slice(-14).reverse().map((s) => [long(s.date), hm(s.total), hm(s.deep), hm(s.light), hm(s.rem), n(s.score)]))}</section>`;
    } else html += empty("Schlaf", "sleep", "violet", "moon");

    if (hrv.length) {
      const last = hrv[hrv.length - 1];
      const dates = lastDays(28);
      const at = dates.map((d) => hrv.find((h) => h.date === d));
      const values = hrv.flatMap((h) => [h.value, h.low, h.high]).filter((v) => v !== null);
      const min = Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10);
      const max = Math.ceil((Math.max(...values) + 5) / 10) * 10;
      const mid = Math.round((min + max) / 2);
      const status = HRV_STATUS[last.status];
      html += `<section class="card pink">${head("heart", "HRV, letzte 28 Nächte")}<div class="big" style="margin-top:10px">${n(last.value)} <small>ms, ${last.date === state.today ? "letzte Nacht" : long(last.date)}</small></div>
        <p class="note">${[last.week !== null ? `7-Tage-Schnitt ${n(last.week)} ms` : "", status ? `Status ${status}` : ""].filter(Boolean).join(", ")}</p>${chart(
          "Nächtliche HRV in Millisekunden, letzte 28 Nächte", 28, max, min, [[min, min], [mid, mid], [max, max]],
          (x, y, step) => {
            let band = "", line = "", dots = "", prev = false;
            at.forEach((h, i) => {
              if (h && h.low !== null && h.high !== null) band += `<rect x="${x(i) - step / 2}" y="${y(h.high)}" width="${step + 0.3}" height="${y(h.low) - y(h.high)}" fill="rgba(255,255,255,.1)"/>`;
              if (h) {
                line += `${prev ? "L" : "M"}${x(i)} ${y(h.value)}`;
                dots += `<circle cx="${x(i)}" cy="${y(h.value)}" r="${i === dates.indexOf(last.date) ? 4 : 2}" fill="rgb(var(--c))"/>`;
              }
              prev = Boolean(h); // Lücken bleiben Lücken
            });
            return `${band}<path d="${line}" fill="none" stroke="rgb(var(--c))" stroke-width="2" stroke-linejoin="round"/>${dots}`;
          },
          (i) => (i % 7 === 6 ? short(dates[i]) : ""),
          (i) => `${long(dates[i])}: ${at[i] ? `${n(at[i].value)} ms${at[i].low !== null && at[i].high !== null ? `, Normalbereich ${n(at[i].low)} bis ${n(at[i].high)}` : ""}` : "keine Daten"}`,
          Math.max(0, dates.indexOf(last.date))
        )}${hrv.some((h) => h.low !== null && h.high !== null) ? '<p class="note">Helle Fläche: dein Normalbereich laut Garmin</p>' : ""}
        ${table(["Nacht", "HRV", "Ø 7 Tage"], hrv.slice().reverse().map((h) => [long(h.date), `${n(h.value)} ms`, `${n(h.week)} ms`]))}</section>`;
    } else html += empty("HRV", "hrv", "pink", "heart");
    return [title, warning("sleep", "hrv") + html];
  }

  function workoutsView() {
    const loaded = Boolean(section("workouts").data);
    const list = items("workouts");
    if (!loaded) return [state.loading ? "Deine Einheiten werden geladen." : "Keine Workouts geladen.", warning("workouts") + empty("Workouts", "workouts", "yellow", "timer")];
    const monday = shift(state.today, -((day(state.today).getDay() + 6) % 7));
    const weeks = [-21, -14, -7, 0].map((k) => {
      const from = shift(monday, k);
      const own = list.filter((w) => w.start.slice(0, 10) >= from && w.start.slice(0, 10) < shift(from, 7));
      return { from, count: own.length, seconds: own.reduce((a, w) => a + w.seconds, 0), meters: own.reduce((a, w) => a + (w.meters || 0), 0) };
    });
    const now = weeks[3];
    const units = (k) => `${k} ${k === 1 ? "Einheit" : "Einheiten"}`;
    const top = Math.max(1, ...weeks.map((w) => w.seconds / 3600));
    const step = top <= 4 ? 1 : top <= 8 ? 2 : top <= 20 ? 5 : 10;
    const max = Math.ceil(top / step) * step;
    const ticks = [];
    for (let v = 0; v <= max; v += step) ticks.push([v, `${v} h`]);
    let html = `<div class="pair">${tile("yellow", "timer", "Zeit", `${hm(now.seconds)} <small>Std</small>`, "diese Woche")}
      ${tile("cyan", "route", "Distanz", `${n(now.meters / 1000, 1)} <small>km</small>`, "diese Woche")}</div>
      <section class="card yellow">${head("bars", "Wochenumfang")}${chart(
        "Trainingsstunden pro Woche, letzte 4 Wochen", 4, max, 0, ticks,
        (x, y) => weeks.map((w, i) => bar(x(i), 24, y(w.seconds / 3600), BOTTOM, "rgb(var(--c))")).join(""),
        (i) => (i === 3 ? "diese" : `ab ${short(weeks[i].from)}`),
        (i) => `Woche ab ${short(weeks[i].from)}: ${hm(weeks[i].seconds)} Std, ${units(weeks[i].count)}, ${n(weeks[i].meters / 1000, 1)} km`,
        3
      )}${table(["Woche ab", "Stunden", "Einheiten", "km"], weeks.slice().reverse().map((w) => [short(w.from), hm(w.seconds), w.count, n(w.meters / 1000, 1)]))}</section>`;
    html += `<section class="card"><h2 style="margin-bottom:6px">Letzte Einheiten</h2>${
      list.slice(0, 10).map((w) => {
        const sport = SPORTS[w.type] || (w.type || "Training").replace(/_/g, " ");
        const [color, symbol] = sportLook(w.type);
        const facts = [w.meters > 0 ? `${n(w.meters / 1000, 1)} km` : "", w.hr ? `Ø ${n(w.hr)} bpm` : ""].filter(Boolean).join(", ");
        return `<div class="item ${color}">${badge(symbol)}<div>${esc(w.name || sport)}<span>${esc(sport)}, ${long(w.start)}</span></div><div>${hm(w.seconds)} Std<span>${facts}</span></div></div>`;
      }).join("") || '<p class="note">Keine Einheiten in den letzten 4 Wochen.</p>'
    }</section>`;
    return [now.count ? `*${units(now.count)}* in dieser Woche.` : "Diese Woche noch *keine Einheit*.", warning("workouts") + html];
  }

  function draw() {
    charts = [];
    const [title, html] = { today: todayView, health: healthView, workouts: workoutsView }[tab]();
    const times = Object.values(state.sections).filter((s) => s.data && s.at).map((s) => s.at);
    $("state").textContent = state.loading
      ? "Wird aktualisiert …"
      : times.length
      ? `Abgerufen ${new Date(Math.max(...times)).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`
      : "Nicht aktualisiert";
    $("view").innerHTML = `<h1>${esc(title).replace(/\*(.+?)\*/, "<em>$1</em>")}</h1>${html}<p class="note">Quelle: Garmin Connect. Keine medizinische Beratung.</p>`;
    $("view").className = animate ? "anim" : "";
    animate = false;
    document.body.className = TABS[tab][1];
    $("tabs").innerHTML = Object.entries(TABS)
      .map(([k, [name, , path]]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${icon(path)}${name}</button>`)
      .join("");
  }

  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-tab]");
    const hit = e.target.closest(".hit");
    if (button) {
      animate = tab !== button.dataset.tab;
      tab = button.dataset.tab;
      draw();
      scrollTo(0, 0);
    } else if (hit) {
      hit.parentNode.querySelectorAll(".on").forEach((el) => el.classList.remove("on"));
      hit.classList.add("on");
      $(`read${hit.dataset.chart}`).innerHTML = charts[hit.dataset.chart](Number(hit.dataset.i));
    }
  });
  $("refresh").onclick = () => {
    if (state.loading) return;
    state.loading = true;
    draw();
    location.href = "garmin-dashboard://refresh";
  };
  $("menu").onclick = () => {
    $("state").textContent = "Dashboard schließen, dann öffnet sich das Menü";
    location.href = "garmin-dashboard://menu";
  };
  window.render = (next) => {
    state = next;
    draw();
  };
  draw();
}

function dashboardHTML(state) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Garmin</title>
<style>:root{color-scheme:dark;--top:${design.bgTop};--bottom:${design.bgBottom};--card:${design.card};--muted:${design.muted};--track:${design.track}}${PAGE_CSS}</style></head>
<body><main><header><span id="state" role="status"></span>
<button id="refresh" aria-label="Aktualisieren"><svg class="icon" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/></svg></button>
<button id="menu" aria-label="Menü"><svg class="icon" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button></header>
<div id="view"></div></main><nav id="tabs" role="tablist"></nav>
<script>(${dashboardPage.toString()})(${embed(state)})</script></body></html>`;
}

// ---------- Einrichtung in der App ----------

async function askForKey() {
  const a = new Alert();
  a.title = "Garmin API-Schlüssel";
  a.message =
    "In Garmin Connect erstellen (connect.garmin.com/app/settings/personalApiToken) und hier einfügen. Er wird nur im Schlüsselbund dieses iPhones gespeichert.";
  a.addSecureTextField("API-Schlüssel");
  a.addAction("Speichern");
  a.addCancelAction("Abbrechen");
  if ((await a.presentAlert()) !== 0) return false;
  const key = a.textFieldValue(0).trim();
  if (!key) return false;
  ALL_KEYS.forEach(removeKeychain);
  Keychain.set(KEY_API, key);
  return true;
}

async function showMenu() {
  const menu = new Alert();
  menu.title = "Garmin";
  menu.addAction("Widget-Vorschau klein");
  menu.addAction("Widget-Vorschau mittel");
  menu.addAction("Widget-Vorschau groß");
  menu.addAction("Schlüssel ändern");
  menu.addAction("Diagnose kopieren");
  menu.addDestructiveAction("Schlüssel und Daten löschen");
  menu.addCancelAction("Schließen");
  const choice = await menu.presentSheet();

  if (choice === 5) ALL_KEYS.forEach(removeKeychain);
  else if (choice === 4) await diagnose();
  else if (choice === 3) {
    if (await askForKey()) await showDashboard();
  } else if (choice >= 0) {
    const family = ["small", "medium", "large"][choice];
    const widget = buildWidget(await loadMetrics(), family);
    if (family === "small") await widget.presentSmall();
    else if (family === "medium") await widget.presentMedium();
    else await widget.presentLarge();
  }
}

async function showDashboard() {
  const view = new WebView();
  let openMenu = false;
  let loading = false;
  let closed = false;

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const result = await loadDashboard();
      if (result.keyProblem) openMenu = true;
      if (!closed) {
        await view.evaluateJavaScript(`render(${embed({ sections: result.sections, today: dateString() })}); null`);
      }
    } catch (e) {
      console.error(e);
    } finally {
      loading = false;
    }
  }

  // Die Knöpfe der Seite melden sich über eigene Adressen
  view.shouldAllowRequest = (req) => {
    if (!req.url.startsWith("garmin-dashboard:")) return true;
    if (req.url.includes("refresh")) refresh();
    if (req.url.includes("menu")) openMenu = true;
    return false;
  };

  await view.loadHTML(dashboardHTML({ sections: savedDashboard(), today: dateString(), loading: true }));
  const shown = view.present(true);
  refresh();
  await shown;
  closed = true;
  if (openMenu) await showMenu();
}

async function runInApp() {
  if (!Keychain.contains(KEY_API) && !(await askForKey())) return;
  await showDashboard();
}

if (config.runsInWidget) {
  Script.setWidget(buildWidget(await loadMetrics(), config.widgetFamily));
} else {
  await runInApp();
}
Script.complete();
