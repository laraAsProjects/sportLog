// The whole page: week (start), calendar, add / edit. Routes in the URL hash:
//   #/            week          #/kalender     calendar
//   #/neu[/<day>] new training  #/training/<id>  change or delete one
// Tapping a day (week strip or calendar) opens a sheet with that day's trainings.
"use strict";

const TYPES = {
  run: { label: "Laufen", emoji: "🏃‍♀️", cat: "run" },
  bike: { label: "Velo", emoji: "🚴‍♀️", cat: "bike" },
  walk: { label: "Spazieren", emoji: "🚶‍♀️", cat: "walk" },
  relax: { label: "Entspannung", emoji: "🪷", cat: "relax" }, // not a training, no colour of its own
  other: { label: "Anderes", emoji: "✨", cat: "other" },
};
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const app = document.getElementById("app");
let trainings = [];
let calMonth = null; // first day of the month shown in the calendar
let backTo = "#/"; // where save / delete / back go: the week or the calendar

// ---------- small helpers ----------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const today = () => new Date(new Date().setHours(0, 0, 0, 0));
const nameOf = (t) => (t.type === "other" ? t.name || "Anderes" : TYPES[t.type].label);

function fmtKm(km) {
  if (km == null) return "";
  return (Math.round(km * 10) === km * 10 ? km.toFixed(1) : km.toFixed(2)) + " km";
}
function fmtDur(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
function fmtDurWords(sec) {
  const min = Math.round(sec / 60);
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${pad(m)} min` : `${m} min`;
}
const speedOf = (t) => (t.km && t.durationSec ? t.km / (t.durationSec / 3600) : null);
const fmtSpeed = (v) => (v == null ? "" : `${v.toFixed(1)} km/h`);
// Laufen and Spazieren also show the pace (min per km), the value the running app uses (Lara, 17.12.2026)
const PACE_TYPES = ["run", "walk"];
function fmtPace(km, sec) {
  const p = Math.round(sec / km); // seconds per km
  return `${Math.floor(p / 60)}:${pad(p % 60)} min/km`;
}
// short = only one value (pace for Laufen/Spazieren), for the narrow cards on the week page
function tempoText(type, km, sec, short = false) {
  if (!km || !sec) return "";
  const speed = fmtSpeed(km / (sec / 3600));
  if (!PACE_TYPES.includes(type)) return speed;
  return short ? fmtPace(km, sec) : `${fmtPace(km, sec)} · ${speed}`;
}
// "1:34:12", "15:52" (min:s), "15.52", "45" (min) -> seconds
function parseDur(s) {
  s = String(s || "").trim().replace(/\s/g, "").replace(/[.,]/g, ":");
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) * 60;
  const p = s.split(":").map(Number);
  if (p.some((x) => !Number.isFinite(x))) return null;
  if (p.length === 2 && p[1] < 60) return p[0] * 60 + p[1];
  if (p.length === 3 && p[1] < 60 && p[2] < 60) return p[0] * 3600 + p[1] * 60 + p[2];
  return null;
}
const parseNum = (s) => { const v = Number(String(s ?? "").trim().replace(",", ".")); return String(s ?? "").trim() && Number.isFinite(v) ? v : null; };
function dateLabel(t) {
  const d = parseDay(t.date);
  return `${WD[(d.getDay() + 6) % 7]} ${d.getDate()}.${d.getMonth() + 1}.` + (t.time ? ` · ${t.time}` : "");
}
function weekRange(mon) {
  const sun = addDays(mon, 6);
  if (mon.getMonth() === sun.getMonth()) return `${mon.getDate()}.–${sun.getDate()}. ${MONTHS[mon.getMonth()]}`;
  return `${mon.getDate()}. ${MONTHS[mon.getMonth()].slice(0, 3)}. – ${sun.getDate()}. ${MONTHS[sun.getMonth()].slice(0, 3)}.`;
}
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600);
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { location.reload(); throw new Error("Bitte neu anmelden"); }
  if (!r.ok) throw new Error((await r.text()) || "Fehler");
  return r.json();
}

// Weeks (Monday) with at least one training in a row, up to this week (or last week, if this one is still empty).
// Entspannung is logged and shown, but it is not a training: not counted, no streak.
const isTraining = (t) => t.type !== "relax";
function streak() {
  const weeks = new Set(trainings.filter(isTraining).map((t) => ymd(monday(parseDay(t.date)))));
  let w = monday(today());
  if (!weeks.has(ymd(w))) w = addDays(w, -7);
  let n = 0;
  while (weeks.has(ymd(w))) { n++; w = addDays(w, -7); }
  return n;
}
const byDay = (day) => trainings.filter((t) => t.date === day).sort((a, b) => (a.time || "").localeCompare(b.time || ""));

const ICON_CAL = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4B3C8F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`;
const ICON_BACK = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4B3C8F" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`;
const ICON_PLUS = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;

function card(t) {
  const sp = speedOf(t);
  const big = t.km ? fmtKm(t.km) : t.durationSec ? fmtDurWords(t.durationSec) : "";
  const det = t.km ? [t.durationSec ? fmtDur(t.durationSec) : "", tempoText(t.type, t.km, t.durationSec, true)].filter(Boolean).join(" · ") : "";
  return `<a class="tr" href="#/training/${esc(t.id)}" style="text-decoration:none;color:inherit">
    <div class="ic bg-${t.type}" aria-hidden="true">${TYPES[t.type].emoji}</div>
    <div class="mid"><p class="name">${esc(nameOf(t))}</p><p class="when">${esc(dateLabel(t))}</p>${t.note ? `<p class="note">${esc(t.note)}</p>` : ""}</div>
    ${big ? `<div class="right"><p class="km c-${t.type}">${esc(big)}</p>${det ? `<p class="det">${esc(det)}</p>` : ""}</div>` : ""}
  </a>`;
}
// Day marker: one training = its colour + emoji. Several = the colours split diagonally
// (up to 3 stripes), no emoji; all of one colour = that colour + a small count badge.
// Entspannung only shows when there's no training that day (lotus on a neutral ground).
const CAT_COLOR = { run: "#F9C6DD", bike: "#C4DBFF", walk: "#BDF2DC", other: "#FFFFFF" };
function dayMark(all) {
  if (!all.length) return { cls: "none", style: "", html: "" };
  const list = all.filter(isTraining);
  if (!list.length) return { cls: "bg-relax", style: "", html: TYPES.relax.emoji };
  if (list.length === 1) return { cls: `bg-${list[0].type}`, style: "", html: TYPES[list[0].type].emoji };
  const cats = [...new Set(list.map((t) => TYPES[t.type].cat))];
  if (cats.length === 1) {
    return { cls: `bg-${list[0].type} many`, style: "", html: `<span class="badge">${list.length}</span>` };
  }
  const cols = cats.slice(0, 3).map((c) => CAT_COLOR[c]);
  const step = 100 / cols.length;
  const stops = cols.map((c, i) => `${c} ${Math.round(i * step)}% ${Math.round((i + 1) * step)}%`).join(", ");
  return { cls: "many split", style: `background: linear-gradient(135deg, ${stops})`, html: "" };
}
const dayDesc = (list) => (list.length ? `${list.length} ${list.length === 1 ? "Training" : "Trainings"}: ${list.map(nameOf).join(", ")}` : "kein Training");

// ---------- day sheet (tap on a day: its trainings, edit, add on that day) ----------

function openDay(day) {
  closeDay();
  const d = parseDay(day);
  const list = byDay(day);
  const row = (t) => {
    const vals = [t.km ? fmtKm(t.km) : "", t.durationSec ? fmtDur(t.durationSec) : "", tempoText(t.type, t.km, t.durationSec)].filter(Boolean);
    const line = [t.time, vals.length ? vals.join(" · ") : "keine weiteren Angaben"].filter(Boolean).join(" · ");
    return `<a class="srow" href="#/training/${esc(t.id)}">
      <span class="ic bg-${t.type}" aria-hidden="true">${TYPES[t.type].emoji}</span>
      <span class="grow"><b>${esc(nameOf(t))}</b><span>${esc(line)}</span>${t.note ? `<span class="snote">${esc(t.note)}</span>` : ""}</span>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4B3C8F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>
    </a>`;
  };
  const el = document.createElement("div");
  el.id = "sheet";
  el.innerHTML = `<div class="shade" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="grip" aria-hidden="true"></div>
      <div class="shead"><h2 id="sheet-title">${WD[(d.getDay() + 6) % 7]} ${d.getDate()}. ${MONTHS[d.getMonth()]}</h2>
        <button class="round" data-close aria-label="Schliessen"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4B3C8F" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      ${list.length ? `<p class="shint">Antippen zum Bearbeiten oder Löschen</p>${list.map(row).join("")}` : `<p class="shint">An diesem Tag kein Training.</p>`}
      <a class="addday" href="#/neu/${day}">+ Training an diesem Tag</a>
    </section>`;
  document.body.appendChild(el);
  el.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeDay));
  el.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setTimeout(closeDay)));
  el.querySelector("button[data-close]").focus();
  document.addEventListener("keydown", escClose);
}
function escClose(e) { if (e.key === "Escape") closeDay(); }
function closeDay() {
  document.getElementById("sheet")?.remove();
  document.removeEventListener("keydown", escClose);
}

// ---------- week page ----------

// The capybara reacts to the week: sleeping, in the water, training, cheering. Always kind.
// Trainings = everything but Entspannung (Spazieren counts).
function moodOf(week) {
  const n = week.filter(isTraining).length;
  if (!week.length) return { capy: "sleepy", alt: "Capybara schläft", big: "Ruhige Woche", sub: "Ausruhen gehört auch dazu" };
  if (!n) return { capy: "water", alt: "Capybara entspannt im Wasser mit Orange auf dem Kopf", big: "Schön entspannt!", sub: "" };
  if (n === 1) return { capy: "train", alt: "Capybara trainiert mit Stirnband", big: "1 Training!", sub: "" };
  return { capy: "cheer", alt: "Capybara jubelt", big: `${n} Trainings!`, sub: "" };
}

function renderWeek() {
  const mon = monday(today());
  const days = [...Array(7)].map((_, i) => addDays(mon, i));
  const week = trainings.filter((t) => t.date >= ymd(mon) && t.date <= ymd(days[6])).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const done = week.filter(isTraining);
  const km = done.reduce((s, t) => s + (t.km || 0), 0);
  const sec = done.reduce((s, t) => s + (t.durationSec || 0), 0);
  const n = done.length;
  const st = streak();
  const mood = moodOf(week);
  const sum = [mood.sub, km ? `${km.toFixed(1)} km` : "", sec ? fmtDurWords(sec) : ""].filter(Boolean).join(" · ");
  const stText = st ? `🔥 ${st} ${st === 1 ? "Woche" : "Wochen"} in Serie` : "🔥 Noch keine Serie";
  const stCheer = st ? (n ? "Weiter so!" : "Noch eins diese Woche?") : "Los geht's!";
  const todayKey = ymd(today());
  app.innerHTML = `
  <div class="head">
    <div><h1>Diese Woche</h1><p class="sub">${esc(weekRange(mon))}</p></div>
    <a class="round" href="#/kalender" aria-label="Kalender und Statistik">${ICON_CAL}</a>
  </div>
  <div class="wide">
    <div class="col">
      <section class="hero" aria-label="Zusammenfassung">
        <div class="top">
          <div class="pic"><img src="/assets/capy-${mood.capy}.svg" alt="${esc(mood.alt)}"></div>
          <div><p class="big">${esc(mood.big)}</p>${sum ? `<p class="sum">${esc(sum)}</p>` : ""}</div>
        </div>
        <div class="streak"><b>${esc(stText)}</b><span>${esc(stCheer)}</span></div>
      </section>
      <section class="strip" aria-label="Tage dieser Woche">
        ${days.map((d, i) => {
          const list = byDay(ymd(d));
          const mk = dayMark(list);
          return `<button class="d${ymd(d) === todayKey ? " today" : ""}" data-day="${ymd(d)}" aria-label="${esc(`${WD[i]} ${d.getDate()}.: ${dayDesc(list)}`)}"><span class="l" aria-hidden="true">${WD[i]}</span><span class="dot ${mk.cls}" style="${mk.style}" aria-hidden="true">${mk.html}</span></button>`;
        }).join("")}
      </section>
      <a class="btn desk-only" href="#/neu">${ICON_PLUS}Training hinzufügen</a>
    </div>
    <div class="col">
      <h2>Was ich gemacht habe</h2>
      <div class="list">${week.length ? week.map(card).join("") : `<p class="empty">Diese Woche noch nichts eingetragen.</p>`}</div>
    </div>
  </div>
  <div class="grow"></div>
  <a class="btn phone-only" href="#/neu">${ICON_PLUS}Training hinzufügen</a>
  <div class="footer"><button class="link" id="logout">Abmelden</button></div>`;
  app.querySelectorAll("button[data-day]").forEach((b) => (b.onclick = () => openDay(b.dataset.day)));
  document.getElementById("logout").onclick = async () => { await fetch("/logout", { method: "POST" }); location.reload(); };
}

// ---------- calendar page ----------

function renderCalendar() {
  const now = today();
  if (!calMonth) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const first = new Date(y, m, 1);
  const daysIn = new Date(y, m + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const monthKey = `${y}-${pad(m + 1)}`;

  let cells = "";
  for (let i = 0; i < lead; i++) cells += `<div class="c blank" aria-hidden="true"></div>`;
  for (let d = 1; d <= daysIn; d++) {
    const key = `${monthKey}-${pad(d)}`;
    const list = byDay(key);
    const mk = dayMark(list);
    const cls = ["c", list.length ? mk.cls : "", key === ymd(now) ? "today" : ""].join(" ");
    cells += `<button class="${cls}" style="${mk.style}" data-day="${key}" aria-label="${esc(`${d}. ${MONTHS[m]}: ${dayDesc(list)}`)}"><span class="n" aria-hidden="true">${d}</span><span class="m" aria-hidden="true">${mk.html}</span></button>`;
  }
  for (let i = 0; i < (7 - ((lead + daysIn) % 7)) % 7; i++) cells += `<div class="c blank" aria-hidden="true"></div>`;

  // last 8 weeks, stacked: Laufen, Velo, Spazieren, Anderes (neutral); Entspannung not counted
  const thisMon = monday(now);
  const weeks = [...Array(8)].map((_, i) => {
    const mon = addDays(thisMon, (i - 7) * 7);
    const list = trainings.filter((t) => isTraining(t) && t.date >= ymd(mon) && t.date <= ymd(addDays(mon, 6)));
    const c = { run: 0, bike: 0, walk: 0, other: 0 };
    for (const t of list) c[TYPES[t.type].cat]++;
    return { mon, n: list.length, c, now: i === 7 };
  });
  const max = Math.max(1, ...weeks.map((w) => w.n));
  const unit = Math.min(24, 92 / max);
  const seg = (n, color, extra = "") => (n ? `<div style="height:${n * unit}px;background:${color};${extra}"></div>` : "");
  const bars = weeks.map((w) => `<div class="w${w.now ? " now" : ""}" role="img" aria-label="${esc(`Woche ab ${w.mon.getDate()}.${w.mon.getMonth() + 1}.: ${w.n} Trainings`)}">
      <b>${w.n || ""}</b>
      <div class="stack">${seg(w.c.run, "#F48FB8")}${seg(w.c.bike, "#7FAEF5")}${seg(w.c.walk, "#5FD4A8")}${seg(w.c.other, "#fff", "box-shadow:inset 0 0 0 2px #CDBEF5;border-radius:0")}</div>
      <span>${w.mon.getDate()}.${w.mon.getMonth() + 1}</span></div>`).join("");

  const inMonth = trainings.filter((t) => isTraining(t) && t.date.startsWith(monthKey));
  const kmMonth = inMonth.reduce((s, t) => s + (t.km || 0), 0);
  const st = streak();

  app.innerHTML = `
  <div class="head left">
    <a class="round" href="#/" aria-label="Zurück zur Woche">${ICON_BACK}</a>
    <h1>Mein Kalender</h1>
  </div>
  <div class="wide">
    <div class="col">
      <section class="cal" aria-label="Kalender">
        <div class="nav">
          <button id="prev" aria-label="Vorheriger Monat">‹</button>
          <p aria-live="polite">${MONTHS[m]} ${y}</p>
          <button id="next" aria-label="Nächster Monat">›</button>
        </div>
        <div class="grid">${WD.map((w) => `<span class="wd">${w}</span>`).join("")}${cells}</div>
      </section>
      <p class="dayhead">Tippe auf einen Tag: Trainings ansehen, ändern oder eins dazufügen.</p>
    </div>
    <div class="col">
      <section class="chart" aria-label="Trainings pro Woche">
        <p class="t">Trainings pro Woche</p>
        <div class="bars">${bars}</div>
        <div class="legend"><span><i style="background:#F48FB8"></i>Laufen</span><span><i style="background:#7FAEF5"></i>Velo</span><span><i style="background:#5FD4A8"></i>Spazieren</span><span><i style="background:#fff;box-shadow:inset 0 0 0 2px #CDBEF5"></i>Anderes</span></div>
      </section>
      <h2 class="tilehead">Im ${esc(MONTHS[m])}</h2>
      <section class="tiles" aria-label="Zahlen im ${esc(MONTHS[m])}">
        <div><b>${inMonth.length}</b><span>Trainings</span></div>
        <div><b>${Math.round(kmMonth * 10) / 10}</b><span>Kilometer</span></div>
        <div aria-label="Serie: ${st} ${st === 1 ? "Woche" : "Wochen"}"><b>🔥 ${st}</b><span>${st === 1 ? "Woche" : "Wochen"}</span></div>
      </section>
    </div>
  </div>`;
  document.getElementById("prev").onclick = () => { calMonth = new Date(y, m - 1, 1); renderCalendar(); };
  document.getElementById("next").onclick = () => { calMonth = new Date(y, m + 1, 1); renderCalendar(); };
  app.querySelectorAll("button[data-day]").forEach((b) => (b.onclick = () => openDay(b.dataset.day)));
}

// ---------- add / edit ----------

// Date of a picture: EXIF first, else the file's change time.
async function fileDate(file) {
  try {
    const e = await exifr.parse(file, { tiff: true, exif: true, gps: false, interop: false, ifd1: false, icc: false, xmp: false, iptc: false, jfif: false, ihdr: false });
    const d = e && (e.DateTimeOriginal || e.CreateDate || e.ModifyDate);
    if (d instanceof Date && !isNaN(d)) return { date: d, src: "exif" };
  } catch { /* no EXIF */ }
  return file.lastModified ? { date: new Date(file.lastModified), src: "file" } : null;
}

function renderForm(existing, day) {
  const t = existing || { type: "run", date: day || ymd(today()), time: day && day !== ymd(today()) ? "" : hm(new Date()), km: null, durationSec: null, extras: {}, photos: [], name: "" };
  const f = {
    type: t.type, name: t.name || "", date: t.date, time: t.time || "", km: t.km != null ? String(t.km) : "",
    dur: t.durationSec ? fmtDur(t.durationSec) : "", note: t.note || "", extras: { ...t.extras }, photos: [...(t.photos || [])],
  };
  let files = []; // new pictures, uploaded on save: { file, url }
  let status = null; // { t1, t2, progress }
  let busy = false, error = "";

  const isScreenshotType = () => f.type === "run" || f.type === "walk";

  function draw() {
    const sp = (() => { const km = parseNum(f.km), s = parseDur(f.dur); return km && s ? km / (s / 3600) : null; })();
    const e = f.extras;
    const typeBtn = (k, main) => `<button type="button" class="bg-${k}${main ? " main" : ""}" data-type="${k}" aria-pressed="${f.type === k}"><span aria-hidden="true">${TYPES[k].emoji}</span>${TYPES[k].label}</button>`;
    const thumbs = [
      ...f.photos.map((p, i) => `<button type="button" class="thumb" data-rm-old="${i}" aria-label="Bild entfernen"><img src="/uploads/${esc(p)}" alt=""><span class="x" aria-hidden="true">✕</span></button>`),
      ...files.map((x, i) => `<button type="button" class="thumb" data-rm-new="${i}" aria-label="Bild entfernen"><img src="${x.url}" alt=""><span class="x" aria-hidden="true">✕</span></button>`),
    ];
    let picture = "";
    if (isScreenshotType()) {
      picture = `<section class="drop">
        <div class="thumbs">${thumbs.length ? thumbs.join("") : `<div class="thumb" aria-hidden="true">📱</div>`}</div>
        <div>
          <p class="t1">${esc(status?.t1 || "Screenshot aus der Adidas-App")}</p>
          <p class="t2">${esc(status?.t2 || "Ich lese Distanz, Dauer und mehr selber heraus. Du prüfst und speicherst.")}</p>
          ${status?.progress != null ? `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(status.progress * 100)}"><i style="width:${Math.round(status.progress * 100)}%"></i></div>` : ""}
          <label class="pick">📷 ${f.photos.length || files.length ? "Anderen Screenshot" : "Screenshot wählen"}<input type="file" accept="image/*" id="shot"></label>
        </div>
      </section>`;
    } else if (f.type === "bike") {
      picture = `<section class="drop bike">
        <div class="thumbs">${thumbs.length ? thumbs.slice(0, 2).join("") + (thumbs.length > 2 ? `<div class="thumb">+${thumbs.length - 2}</div>` : "") : `<div class="thumb" aria-hidden="true">📷</div>`}</div>
        <div>
          <p class="t1">${esc(status?.t1 || "Fotos vom Velo-Display")}</p>
          <p class="t2">${esc(status?.t2 || "Optional, als Beleg. Zeit und km tippst du unten ein.")}</p>
          <label class="pick">📷 Fotos wählen<input type="file" accept="image/*" multiple id="bikepics"></label>
        </div>
      </section>`;
    } else if (thumbs.length) {
      picture = `<section class="drop"><div class="thumbs">${thumbs.join("")}</div></section>`;
    }

    app.innerHTML = `
    <div class="head left">
      <a class="round" href="${backTo}" aria-label="Zurück">${ICON_BACK}</a>
      <h1>${existing ? "Training ändern" : "Neues Training"}</h1>
    </div>
    <div class="wide">
      <div class="col">
        <div class="types" role="group" aria-label="Art">${typeBtn("run", true)}${typeBtn("bike", true)}${typeBtn("walk", true)}${typeBtn("relax")}${typeBtn("other")}</div>
        ${picture}
        ${existing && f.photos.length ? `<div class="photos" aria-label="Gespeicherte Bilder">${f.photos.map((p) => `<a href="/uploads/${esc(p)}" target="_blank" rel="noopener"><img src="/uploads/${esc(p)}" alt="Gespeichertes Bild öffnen"></a>`).join("")}</div>` : ""}
      </div>
      <div class="col">
        <form class="form" id="f" novalidate>
          ${f.type === "other" ? `<label class="full">Was?<input id="name" value="${esc(f.name)}" maxlength="40" placeholder="z. B. Yoga, Krafttraining"></label>` : ""}
          <label>Datum<input id="date" type="date" value="${esc(f.date)}" required></label>
          <label>${isScreenshotType() ? "Start" : "Uhrzeit"}<input id="time" type="time" value="${esc(f.time)}"></label>
          <label>Distanz (km)<input id="km" inputmode="decimal" value="${esc(f.km)}" placeholder="${f.type === "bike" ? "7.0" : ""}"></label>
          <label>Dauer<input id="dur" inputmode="text" value="${esc(f.dur)}" placeholder="${f.type === "bike" ? "15:52" : "1:34:12"}" aria-describedby="durhint"><span class="hint" id="durhint">h:mm:ss oder mm:ss</span></label>
          <label class="full">Notiz<input id="note" value="${esc(f.note)}" maxlength="200" placeholder="z. B. Krafttraining Beine"></label>
          <p class="hint full formhint">Nur Art und Datum sind nötig, alles andere freiwillig.</p>
          ${sp != null ? `<div class="speed full"><span>Tempo (berechnet)</span><b class="c-${f.type}" id="speed">${esc(tempoText(f.type, parseNum(f.km), parseDur(f.dur)))}</b></div>` : ""}
        </form>
        ${isScreenshotType() ? `<section class="extras">
          <p>Weitere Werte (werden mitgespeichert)</p>
          <div class="grid">
            <label>Pace (min/km)<input data-x="pace" value="${esc(e.pace ?? "")}"></label>
            <label>Kalorien<input data-x="calories" inputmode="numeric" value="${esc(e.calories ?? "")}"></label>
            <label>Ø Tempo (km/h)<input data-x="avgSpeed" inputmode="decimal" value="${esc(e.avgSpeed ?? "")}"></label>
            <label>Max. Tempo (km/h)<input data-x="maxSpeed" inputmode="decimal" value="${esc(e.maxSpeed ?? "")}"></label>
            <label>Höhe hinauf (m)<input data-x="elevGain" inputmode="numeric" value="${esc(e.elevGain ?? "")}"></label>
            <label>Höhe hinunter (m)<input data-x="elevLoss" inputmode="numeric" value="${esc(e.elevLoss ?? "")}"></label>
          </div>
        </section>` : ""}
        ${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
        <button class="btn" id="save" ${busy ? "disabled" : ""}>${busy ? "Speichere…" : "Speichern"}</button>
        ${existing ? `<button class="btn danger" id="del">Training löschen</button>` : ""}
      </div>
    </div>`;
    wire();
  }

  function readInputs() {
    const v = (id) => document.getElementById(id)?.value ?? "";
    if (document.getElementById("name")) f.name = v("name");
    f.date = v("date"); f.time = v("time"); f.km = v("km"); f.dur = v("dur"); f.note = v("note");
    app.querySelectorAll("[data-x]").forEach((i) => { f.extras[i.dataset.x] = i.value.trim(); });
  }

  function wire() {
    app.querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => { readInputs(); f.type = b.dataset.type; status = null; draw(); }));
    // live speed
    for (const id of ["km", "dur"]) document.getElementById(id).addEventListener("input", () => { readInputs(); const el = document.getElementById("speed"); const km = parseNum(f.km), s = parseDur(f.dur); if (el && km && s) el.textContent = tempoText(f.type, km, s); else if (!el && km && s) { draw(); document.getElementById(id).focus(); const i = document.getElementById(id); i.setSelectionRange(i.value.length, i.value.length); } });
    app.querySelectorAll("[data-rm-old]").forEach((b) => (b.onclick = () => { readInputs(); f.photos.splice(Number(b.dataset.rmOld), 1); draw(); }));
    app.querySelectorAll("[data-rm-new]").forEach((b) => (b.onclick = () => { readInputs(); URL.revokeObjectURL(files[Number(b.dataset.rmNew)].url); files.splice(Number(b.dataset.rmNew), 1); draw(); }));
    const shot = document.getElementById("shot");
    if (shot) shot.onchange = () => shot.files[0] && onScreenshot(shot.files[0]);
    const pics = document.getElementById("bikepics");
    if (pics) pics.onchange = () => pics.files.length && onBikePhotos([...pics.files]);
    document.getElementById("save").onclick = (ev) => { ev.preventDefault(); save(); };
    document.getElementById("f").onsubmit = (ev) => { ev.preventDefault(); save(); };
    const del = document.getElementById("del");
    if (del) del.onclick = async () => {
      if (!confirm(`«${nameOf(existing)}» vom ${dateLabel(existing)} löschen?`)) return;
      try { trainings = (await api("DELETE", `/api/trainings/${existing.id}`)).trainings; toast("Gelöscht"); location.hash = backTo; }
      catch (e) { error = e.message; draw(); }
    };
  }

  async function onScreenshot(file) {
    readInputs();
    files.forEach((x) => URL.revokeObjectURL(x.url));
    files = [{ file, url: URL.createObjectURL(file) }];
    f.photos = [];
    status = { t1: "Lese Screenshot…", t2: "Das dauert ein paar Sekunden (beim ersten Mal etwas länger).", progress: 0 };
    draw();
    const when = await fileDate(file);
    let step = 0;
    try {
      const { fields: r } = await RunOCR.read(file, (m) => {
        if (m.status === "recognizing text") {
          if (m.progress === 0) step++;
          status.progress = Math.min(1, ((step > 1 ? 0.75 : 0) + m.progress * (step > 1 ? 0.25 : 0.75)));
          const bar = app.querySelector(".bar i");
          if (bar) bar.style.width = Math.round(status.progress * 100) + "%";
        }
      });
      readInputs();
      if (r.km != null) f.km = String(r.km);
      if (r.duration) { const s = parseDur(r.duration); if (s) f.dur = fmtDur(s); }
      for (const k of ["pace", "calories", "avgSpeed", "maxSpeed", "elevGain", "elevLoss"]) if (r[k] != null) f.extras[k] = String(r[k]);
      if (r.startTime) f.extras.startTime = r.startTime;
      if (r.ago) f.extras.ago = r.ago;
      // date: picture time minus "x hours/days ago"; time: the START TIME row
      if (when) {
        let d = new Date(when.date);
        const m = (r.ago || "").match(/^(\d+)([mhd])$/);
        if (m) d = new Date(d.getTime() - Number(m[1]) * { m: 60e3, h: 3600e3, d: 864e5 }[m[2]]);
        if (r.startTime) {
          const [sh, sm] = r.startTime.split(":").map(Number);
          if (sh * 60 + sm > d.getHours() * 60 + d.getMinutes() + 60) d = addDays(d, -1); // run started before midnight
          f.time = r.startTime;
        } else f.time = hm(d);
        f.date = ymd(d);
      } else if (r.startTime) f.time = r.startTime;
      const missing = [r.km == null && "Distanz", !r.duration && "Dauer", !r.startTime && "Startzeit"].filter(Boolean);
      const src = when ? (when.src === "exif" ? "Datum aus dem Bild." : "Datum aus der Datei (bitte prüfen).") : "Datum bitte eintragen.";
      status = missing.length
        ? { t1: "Screenshot teilweise gelesen", t2: `Nicht gefunden: ${missing.join(", ")}. Bitte ergänzen. ${src}` }
        : { t1: "Screenshot gelesen", t2: `Bitte kurz prüfen, dann speichern. ${src}` };
    } catch (e) {
      console.error(e);
      status = { t1: "Lesen ging nicht", t2: "Bitte die Werte selber eintragen." };
    }
    draw();
  }

  async function onBikePhotos(list) {
    readInputs();
    for (const file of list) files.push({ file, url: URL.createObjectURL(file) });
    const dates = (await Promise.all(list.map(fileDate))).filter(Boolean);
    if (dates.length) {
      const first = dates.sort((a, b) => a.date - b.date)[0];
      f.date = ymd(first.date); f.time = hm(first.date);
      status = { t1: `${files.length + f.photos.length} Foto${files.length + f.photos.length > 1 ? "s" : ""} dabei`, t2: first.src === "exif" ? "Datum und Zeit aus dem Foto. Zeit und km bitte eintippen." : "Datum aus der Datei (bitte prüfen). Zeit und km bitte eintippen." };
    }
    draw();
  }

  async function save() {
    readInputs();
    error = "";
    const km = parseNum(f.km), sec = parseDur(f.dur);
    const bad = [];
    if (!f.date) bad.push("Datum");
    if (f.km.trim() && (km == null || km < 0)) bad.push("Distanz (Zahl, z. B. 7.0)");
    if (f.dur.trim() && !sec) bad.push("Dauer (z. B. 15:52 oder 1:34:12)");
    if (bad.length) { error = `Bitte prüfen: ${bad.join(", ")}`; draw(); return; }
    busy = true; draw();
    try {
      const uploaded = [];
      for (const x of files) {
        const r = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": x.file.type || "image/jpeg" }, body: x.file });
        if (!r.ok) throw new Error(await r.text() || "Bild hochladen ging nicht");
        uploaded.push((await r.json()).file);
      }
      const extras = {};
      if (isScreenshotType()) {
        for (const [k, v] of Object.entries(f.extras)) if (v !== "" && v != null) extras[k] = ["pace", "startTime", "ago"].includes(k) ? v : parseNum(v);
      }
      const body = { type: f.type, name: f.name, date: f.date, time: f.time, km, durationSec: sec, note: f.note, extras, photos: [...f.photos, ...uploaded] };
      const r = existing ? await api("PUT", `/api/trainings/${existing.id}`, body) : await api("POST", "/api/trainings", body);
      trainings = r.trainings;
      files.forEach((x) => URL.revokeObjectURL(x.url));
      toast(existing ? "Gespeichert" : "Gespeichert, super! 🎉");
      location.hash = backTo;
    } catch (e) {
      busy = false; error = e.message; draw();
    }
  }

  draw();
}

// ---------- routing ----------

function route() {
  const h = location.hash || "#/";
  closeDay();
  window.scrollTo(0, 0);
  if (h === "#/kalender") { backTo = h; return renderCalendar(); }
  const n = h.match(/^#\/neu(?:\/(\d{4}-\d{2}-\d{2}))?$/);
  if (n) return renderForm(null, n[1]);
  const m = h.match(/^#\/training\/([\w-]+)$/);
  if (m) {
    const t = trainings.find((x) => x.id === m[1]);
    if (t) return renderForm(t);
  }
  backTo = "#/";
  renderWeek();
}
window.addEventListener("hashchange", route);
api("GET", "/api/trainings").then((r) => { trainings = r.trainings; route(); }).catch((e) => { app.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
