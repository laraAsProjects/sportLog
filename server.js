// Training log: one person, one password. Running/walking (Adidas Running screenshot, read in
// the browser), gym bike, relaxation and other trainings; a week page and a calendar.
// No dependencies on the server side, just Node (>= 20). The npm packages are only
// files the browser loads (OCR, photo date, fonts).
//
//   data/config.json     password + secret - never committed (or env PASSWORD + SECRET)
//   data/trainings.json  all trainings (+ deleted ones, kept as a safety net) - never committed
//   data/uploads/        the original pictures (screenshots, bike photos) - never committed
//   data/backups/        one copy of trainings.json per day, the last 60 kept

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const PUBLIC_DIR = path.join(ROOT, "public");
const NM = path.join(ROOT, "node_modules");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const PORT = Number(process.env.PORT || 3000);
const COOKIE_DAYS = 400;
const MAX_UPLOAD = 25 * 1024 * 1024;

// ---------- config ----------

const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const config = fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) : {};
if (process.env.PASSWORD) config.password = process.env.PASSWORD;
if (process.env.SECRET) config.secret = process.env.SECRET;
if (!config.password) throw new Error("No password: put it in data/config.json (see config.example.json) or set PASSWORD");
if (!config.secret || config.secret.length < 16) throw new Error("No secret (min. 16 characters): data/config.json 'secret' or SECRET");

// ---------- state ----------

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, "trainings.json");
let state = { trainings: [], deleted: [] };
if (fs.existsSync(STATE_FILE)) state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) };

function save() {
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, STATE_FILE);
}

// One copy per day in data/backups/, the last 60 kept. Code updates never touch data/.
const BACKUP_DIR = path.join(DATA_DIR, "backups");
function backup() {
  if (!fs.existsSync(STATE_FILE)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(BACKUP_DIR, `trainings-${day}.json`);
  if (!fs.existsSync(file)) fs.copyFileSync(STATE_FILE, file);
  const all = fs.readdirSync(BACKUP_DIR).filter((f) => /^trainings-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const old of all.slice(0, -60)) fs.unlinkSync(path.join(BACKUP_DIR, old));
}
backup();
setInterval(backup, 3600e3);

// ---------- login cookie ----------

function sign(text) {
  return crypto.createHmac("sha256", config.secret).update(text).digest("base64url");
}
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
const pwTag = () => sign("pw:" + config.password).slice(0, 12); // new password = logged out everywhere
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p.length === 2));
}
function authCookie(req, value, days = COOKIE_DAYS) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `sl_auth=${value}; Path=/; Max-Age=${days * 86400}; HttpOnly; SameSite=Lax${secure}`;
}
function isLoggedIn(req) {
  const v = cookies(req).sl_auth;
  return !!v && safeEqual(v, sign("auth." + pwTag()));
}

// Brute-force protection: 10 wrong passwords per 15 min per IP.
const attempts = new Map();
function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  return (fwd ? fwd.split(",")[0] : req.socket.remoteAddress || "").trim();
}
function tooManyAttempts(ip) {
  const a = attempts.get(ip);
  return a && a.reset > Date.now() && a.count >= 10;
}
function noteFailure(ip) {
  const a = attempts.get(ip);
  if (!a || a.reset < Date.now()) attempts.set(ip, { count: 1, reset: Date.now() + 15 * 60e3 });
  else a.count++;
}

// ---------- validation ----------

const TYPES_OF_TRAINING = ["run", "bike", "walk", "relax", "other"];
const EXTRA_NUMBERS = ["calories", "avgSpeed", "maxSpeed", "elevGain", "elevLoss"];
const EXTRA_TEXTS = ["pace", "startTime", "ago"];

function cleanText(v, max = 40) {
  return String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
}
function num(v, min, max) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}
// Returns [training, error]
function cleanTraining(body, old = {}) {
  const type = TYPES_OF_TRAINING.includes(body.type) ? body.type : null;
  if (!type) return [null, "Art fehlt"];
  const name = type === "other" ? cleanText(body.name) : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : null;
  if (!date || isNaN(Date.parse(date))) return [null, "Datum fehlt"];
  const time = /^\d{2}:\d{2}$/.test(body.time || "") ? body.time : "";
  const km = num(body.km, 0, 1000);
  if (km === undefined) return [null, "Distanz ungültig"];
  const durationSec = num(body.durationSec, 1, 48 * 3600);
  if (durationSec === undefined) return [null, "Dauer ungültig"];
  const extras = {};
  for (const k of EXTRA_NUMBERS) {
    const v = num(body.extras?.[k], -100000, 100000);
    if (v !== null && v !== undefined) extras[k] = v;
  }
  for (const k of EXTRA_TEXTS) {
    const v = cleanText(body.extras?.[k], 20);
    if (v) extras[k] = v;
  }
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .filter((p) => typeof p === "string" && /^[\w-]+\.(jpg|png|webp|heic|gif)$/.test(p) && fs.existsSync(path.join(UPLOAD_DIR, p)))
    .slice(0, 10);
  const note = cleanText(body.note, 200);
  // only type and date are required; everything else may be missing
  return [{ id: old.id, type, name, date, time, km: km || null, durationSec: durationSec ? Math.round(durationSec) : null, note, extras, photos, createdAt: old.createdAt }, null];
}

// ---------- responses ----------

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".heic": "image/heic",
  ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".woff2": "font/woff2", ".gz": "application/octet-stream",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", ...headers });
  res.end(body);
}
const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj), { "Content-Type": "application/json", "Cache-Control": "no-store" });
function sendFile(res, file, headers = {}) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, "Not found");
    send(res, 200, buf, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", ...headers });
  });
}
// Pages link their files with ?v=<last change>, so phones never keep an old version.
function sendPage(res, name) {
  const files = fs.readdirSync(PUBLIC_DIR);
  const v = Math.max(...files.map((f) => fs.statSync(path.join(PUBLIC_DIR, f)).mtimeMs)).toString(36).slice(0, 8);
  const html = fs.readFileSync(path.join(PUBLIC_DIR, name), "utf8").replace(/(\/assets\/[\w.-]+\.(?:js|css))"/g, `$1?v=${v}"`);
  send(res, 200, html, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" });
}

function readJson(req, limit = 20000) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > limit) { reject(new Error("too big")); req.destroy(); }
    });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error("bad json")); }
    });
  });
}

// Browser-side libraries, served from node_modules (only these files).
function vendorFile(p) {
  const name = p.slice("/vendor/".length);
  const fixed = {
    "tesseract.min.js": "tesseract.js/dist/tesseract.min.js",
    "worker.min.js": "tesseract.js/dist/worker.min.js",
    "exifr.js": "exifr/dist/lite.umd.js",
    "lang/eng.traineddata.gz": "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  };
  if (fixed[name]) return path.join(NM, fixed[name]);
  let m = name.match(/^core\/(tesseract-core[\w-]*\.(?:wasm\.js|wasm|js))$/);
  if (m) return path.join(NM, "tesseract.js-core", m[1]);
  m = name.match(/^fonts\/((fredoka|nunito)-latin-\d00-normal\.woff2)$/);
  if (m) return path.join(NM, "@fontsource", m[2], "files", m[1]);
  return null;
}

const ID = () => crypto.randomBytes(9).toString("base64url");
const sorted = () => [...state.trainings].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

// ---------- routes ----------
//   GET  /                        login page or app
//   POST /login {password}        POST /logout
//   GET  /assets/<file>           page code (public: no data in it)
//   GET  /vendor/<file>           OCR, photo-date and font files (public)
//   GET  /api/trainings           all trainings
//   POST /api/trainings           new training        PUT /api/trainings/<id>   change
//   DELETE /api/trainings/<id>    delete (kept in "deleted" in trainings.json)
//   POST /api/upload              raw picture body (Content-Type image/...) -> {file}
//   GET  /uploads/<file>          a picture

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;

    if (req.method === "GET" && /^\/assets\/[\w.-]+$/.test(p)) {
      return sendFile(res, path.join(PUBLIC_DIR, p.slice(8)), { "Cache-Control": "no-cache" });
    }
    if (req.method === "GET" && p === "/manifest.webmanifest") {
      return sendFile(res, path.join(PUBLIC_DIR, "manifest.webmanifest"), { "Cache-Control": "no-cache" });
    }
    if (req.method === "GET" && p.startsWith("/vendor/")) {
      const file = vendorFile(p);
      if (!file) return send(res, 404, "Not found");
      return sendFile(res, file, { "Cache-Control": "public, max-age=604800" });
    }

    if (p === "/login" && req.method === "POST") {
      const ip = clientIp(req);
      if (tooManyAttempts(ip)) return send(res, 429, "Too many attempts");
      const body = await readJson(req).catch(() => null);
      if (!body || !safeEqual(String(body.password || "").trim(), String(config.password).trim())) { noteFailure(ip); return send(res, 401, "Wrong password"); }
      return send(res, 204, "", { "Set-Cookie": authCookie(req, sign("auth." + pwTag())) });
    }
    if (p === "/logout" && req.method === "POST") {
      return send(res, 204, "", { "Set-Cookie": authCookie(req, "", 0) });
    }

    const loggedIn = isLoggedIn(req);
    if (p === "/" && req.method === "GET") return sendPage(res, loggedIn ? "app.html" : "login.html");
    if (!loggedIn) return send(res, 401, "Login needed");

    if (req.method === "GET" && /^\/uploads\/[\w-]+\.(jpg|png|webp|heic|gif)$/.test(p)) {
      return sendFile(res, path.join(UPLOAD_DIR, p.slice(9)), { "Cache-Control": "private, max-age=31536000, immutable" });
    }

    if (p === "/api/trainings" && req.method === "GET") return json(res, { trainings: sorted() });

    if (p === "/api/upload" && req.method === "POST") {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heic", "image/gif": "gif" }[(req.headers["content-type"] || "").split(";")[0].trim()];
      if (!ext) return send(res, 415, "Nur Bilder");
      if (Number(req.headers["content-length"] || 0) > MAX_UPLOAD) return send(res, 413, "Bild zu gross (max. 25 MB)");
      const name = `${new Date().toISOString().slice(0, 10)}-${ID()}.${ext}`;
      const tmp = path.join(UPLOAD_DIR, name + ".part");
      const out = fs.createWriteStream(tmp);
      let size = 0, tooBig = false;
      req.on("data", (c) => {
        size += c.length;
        if (size > MAX_UPLOAD && !tooBig) { tooBig = true; out.destroy(); fs.rm(tmp, () => {}); send(res, 413, "Bild zu gross (max. 25 MB)"); req.destroy(); }
      });
      req.pipe(out);
      out.on("error", () => { if (!tooBig) { tooBig = true; send(res, 500, "Speichern ging nicht"); } });
      out.on("finish", () => {
        if (tooBig) return;
        if (!size) { fs.rm(tmp, () => {}); return send(res, 400, "Leeres Bild"); }
        fs.renameSync(tmp, path.join(UPLOAD_DIR, name));
        json(res, { file: name });
      });
      return;
    }

    if (p === "/api/trainings" && req.method === "POST") {
      const body = await readJson(req).catch(() => null);
      if (!body) return send(res, 400, "Bad request");
      const [t, err] = cleanTraining(body, { id: ID(), createdAt: new Date().toISOString() });
      if (err) return send(res, 400, err);
      state.trainings.push(t);
      save();
      return json(res, { training: t, trainings: sorted() });
    }

    const m = p.match(/^\/api\/trainings\/([\w-]+)$/);
    if (m) {
      const i = state.trainings.findIndex((t) => t.id === m[1]);
      if (i < 0) return send(res, 404, "Unbekanntes Training");
      if (req.method === "PUT") {
        const body = await readJson(req).catch(() => null);
        if (!body) return send(res, 400, "Bad request");
        const [t, err] = cleanTraining(body, state.trainings[i]);
        if (err) return send(res, 400, err);
        state.trainings[i] = { ...t, updatedAt: new Date().toISOString() };
        save();
        return json(res, { training: state.trainings[i], trainings: sorted() });
      }
      if (req.method === "DELETE") {
        const [t] = state.trainings.splice(i, 1);
        state.deleted.push({ ...t, deletedAt: new Date().toISOString() }); // pictures stay in uploads/
        save();
        return json(res, { trainings: sorted() });
      }
    }
    return send(res, 404, "Not found");
  } catch (err) {
    console.error(err);
    send(res, 500, "Error");
  }
});

server.listen(PORT, () => {
  console.log(`Trainings on http://localhost:${PORT}  (${state.trainings.length} trainings)`);
});
