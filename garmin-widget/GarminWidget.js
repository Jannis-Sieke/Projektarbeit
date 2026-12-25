// Garmin Tagesaktivität: Homescreen-Widget für Scriptable (iOS)
//
// Quelle: Garmin Connect Personal API (nur lesend, nur eigene Daten).
// Der API-Schlüssel wird beim ersten Start abgefragt und liegt danach im
// iOS-Schlüsselbund. Er gehört NICHT in diese Datei.

// Design des Widgets: "schwarz" oder "blau"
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

const TOKEN_MAX_AGE_MS = 22 * 60 * 60 * 1000; // Garmin: höchstens 24 Stunden gültig
const REFRESH_MINUTES = 20; // Wunsch an iOS, keine Garantie
const DEFAULT_STEP_GOAL = 10000; // nur falls Garmin kein Ziel liefert

const DESIGNS = {
  schwarz: { bgTop: "#1F1F1F", bgBottom: "#0C0C0C", muted: "#A1A1A6", track: "#3A3A3C" },
  blau: { bgTop: "#14213A", bgBottom: "#0B1220", muted: "#A9B6CC", track: "#2A3956" },
};
const design = DESIGNS[DESIGN] || DESIGNS.schwarz;

const COLOR = {
  bgTop: new Color(design.bgTop),
  bgBottom: new Color(design.bgBottom),
  text: new Color("#FFFFFF"),
  muted: new Color(design.muted),
  track: new Color(design.track),
  steps: new Color("#3DD6C3"),
  calories: new Color("#FF9F5A"),
  minutes: new Color("#FF7A95"),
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

function todayString() {
  const d = new Date();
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
  const date = todayString();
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
    return { metrics, error: e.message || "Unbekannter Fehler" };
  }
}

// ---------- Anzeige ----------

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
  const symbol = SFSymbol.named(name);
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
    { icon: "heart.fill", color: COLOR.minutes, label: "Training", value: formatNumber(m.minutes), unit: "Min" },
    { icon: "clock.fill", color: COLOR.active, label: "Aktive Zeit", value: formatDuration(m.activeSeconds), unit: "Std" },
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
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);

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
  removeKeychain(KEY_TOKEN);
  removeKeychain(KEY_CACHE);
  Keychain.set(KEY_API, key);
  return true;
}

async function runInApp() {
  if (!Keychain.contains(KEY_API) && !(await askForKey())) return;

  const menu = new Alert();
  menu.title = "Garmin Tagesaktivität";
  menu.addAction("Vorschau klein");
  menu.addAction("Vorschau mittel");
  menu.addAction("Vorschau groß");
  menu.addAction("Schlüssel ändern");
  menu.addDestructiveAction("Schlüssel und Daten löschen");
  menu.addCancelAction("Schließen");
  const choice = await menu.presentSheet();

  if (choice === 4) {
    [KEY_API, KEY_TOKEN, KEY_CACHE].forEach(removeKeychain);
    return;
  }
  if (choice === 3 && !(await askForKey())) return;
  if (choice < 0) return;

  const family = ["small", "medium", "large", "medium"][choice];
  const widget = buildWidget(await loadMetrics(), family);
  if (family === "small") await widget.presentSmall();
  else if (family === "medium") await widget.presentMedium();
  else await widget.presentLarge();
}

if (config.runsInWidget) {
  Script.setWidget(buildWidget(await loadMetrics(), config.widgetFamily));
} else {
  await runInApp();
}
Script.complete();
