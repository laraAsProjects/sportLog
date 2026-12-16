// Reads an Adidas Running screenshot in the browser (tesseract.js, no server, no AI).
//
// 1. OCR of the whole picture: the small rows (AVG. PACE, AVG. SPEED, MAX. SPEED,
//    ELEVATION GAIN/LOSS, START TIME, "4 HOURS AGO") read fine as they are.
// 2. The big numbers at the top (distance, duration, calories) don't. So: find the
//    label line under them ("DISTANCE (KM)", "DURATION", "CALORIES") in the word boxes
//    of step 1, cut out the strip above it (fallback: 19%-26% of the height), cut it per
//    column, enlarge, turn it black-and-white and read it again with digits only
//    (3 variants per number, majority wins). Then the whole strip for anything missing.
// Everything found is only a suggestion: the form shows it for checking.
(function () {
  let workerP = null;
  let progress = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error("OCR konnte nicht geladen werden"));
      document.head.appendChild(s);
    });
  }
  function getWorker() {
    if (!workerP) {
      const o = location.origin;
      workerP = loadScript("/vendor/tesseract.min.js").then(() =>
        Tesseract.createWorker("eng", 1, {
          workerPath: o + "/vendor/worker.min.js",
          corePath: o + "/vendor/core",
          langPath: o + "/vendor/lang",
          logger: (m) => progress && progress(m),
        })
      );
      workerP.catch(() => { workerP = null; });
    }
    return workerP;
  }

  async function toCanvas(file) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    return c;
  }

  // Crop + enlarge + black-and-white (dark text on light ground; inverted for dark mode).
  function prepStrip(src, x, y, w, h, scale = 2, th = 140) {
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    let sum = 0;
    const gray = new Uint8ClampedArray(d.length / 4);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      sum += gray[i];
    }
    const invert = sum / gray.length < 128;
    for (let i = 0; i < gray.length; i++) {
      let v = invert ? 255 - gray[i] : gray[i];
      if (th != null) v = v < th ? 0 : 255;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function wordsOf(data) {
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
      if (w.text && w.text.trim()) out.push({ text: w.text.trim(), ...w.bbox });
    }
    return out;
  }
  // All words on the same row as the box (vertical overlap), left to right, joined.
  function rowText(words, box, minX = -1) {
    const h = box.y1 - box.y0;
    return words
      .filter((w) => w.x0 > minX && (w.y0 + w.y1) / 2 > box.y0 - h * 0.6 && (w.y0 + w.y1) / 2 < box.y1 + h * 0.6)
      .sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(" ");
  }
  const toNum = (s) => (s == null ? null : Number(String(s).replace(",", ".")));

  // Small rows: label word(s) -> value right of it.
  function readRows(words) {
    const out = {};
    const find = (re) => words.find((w) => re.test(w.text));
    const rows = [
      ["pace", /^PACE$/i, /(\d{1,2})\s*[:.]\s*(\d{2})/, (m) => `${Number(m[1])}:${m[2]}`],
      ["avgSpeed", /^SPEED$/i, /(\d{1,3}(?:[.,]\d{1,2})?)\s*km/i, (m) => toNum(m[1]), /AVG/i],
      ["maxSpeed", /^SPEED$/i, /(\d{1,3}(?:[.,]\d{1,2})?)\s*km/i, (m) => toNum(m[1]), /MAX/i],
      ["elevGain", /^GAIN$/i, /(\d{1,5})\s*m\b/i, (m) => toNum(m[1])],
      ["elevLoss", /^LOSS$/i, /(\d{1,5})\s*m\b/i, (m) => toNum(m[1])],
      ["startTime", /^TIME$/i, /(\d{1,2})\s*[:.]\s*(\d{2})/, (m) => `${m[1].padStart(2, "0")}:${m[2]}`, /START/i],
    ];
    for (const [key, labelRe, valRe, conv, needRe] of rows) {
      for (const w of words.filter((x) => labelRe.test(x.text))) {
        const label = rowText(words, w, -1);
        if (needRe && !needRe.test(label)) continue;
        if (key === "startTime" && /HOUR|AGO/i.test(label)) continue;
        const right = rowText(words, w, w.x1);
        const m = right.match(valRe);
        if (m) { out[key] = conv(m); break; }
      }
    }
    // "4 HOURS AGO", "2 DAYS AGO", "YESTERDAY", "A MINUTE AGO"
    const all = words.map((w) => w.text).join(" ");
    let m = all.match(/\b(\d{1,2}|AN?|ONE)\s+(MINUTES?|HOURS?|DAYS?)\s+AGO\b/i);
    if (m) {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
      const unit = m[2].toUpperCase().startsWith("MIN") ? "m" : m[2].toUpperCase().startsWith("H") ? "h" : "d";
      out.ago = `${n}${unit}`;
    } else if (/\bYESTERDAY\b/i.test(all)) out.ago = "1d";
    else if (/\bTODAY\b/i.test(all)) out.ago = "0h";
    return out;
  }

  const RE_DIST = /^\d{1,3}[.,]\d{1,2}$/;
  const RE_DUR = /^\d{1,2}:\d{2}(:\d{2})?$/;
  const RE_CAL = /^\d{1,5}$/;
  function cleanToken(t) { return t.replace(/[^\d.:,]/g, "").replace(/^[.:,]+|[.:,]+$/g, ""); }
  function fixDistance(t) {
    if (RE_DIST.test(t)) return toNum(t);
    if (/^\d{3,5}$/.test(t)) return Number(t.slice(0, -2) + "." + t.slice(-2)); // dot not seen: Adidas shows 2 decimals
    return null;
  }

  // Big numbers: cut out the strip above the label line and read it with digits only.
  const findLabels = (words) => ({
    km: words.find((w) => /^DIST/i.test(w.text)) || words.find((w) => /^\(?KM\)$/i.test(w.text)),
    dur: words.find((w) => /^DURAT/i.test(w.text)),
    cal: words.find((w) => /^CALOR/i.test(w.text)),
  });
  async function readBig(worker, canvas, words) {
    let labels = findLabels(words);
    let found = Object.values(labels).filter(Boolean);
    if (!found.length) {
      // Labels garbled (e.g. right at the top edge): read the part above the first known row again, enlarged.
      const anchor = words.find((w) => /STREAK|PACE|SPEED/i.test(w.text));
      const bottom = Math.min(canvas.height, anchor ? anchor.y0 : Math.round(canvas.height * 0.45));
      const c = document.createElement("canvas");
      c.width = canvas.width * 2; c.height = bottom * 2;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(canvas, 0, 0, canvas.width, bottom, 0, 0, c.width, c.height);
      const r = await worker.recognize(c, {}, { blocks: true });
      labels = findLabels(wordsOf(r.data).map((w) => ({ ...w, x0: w.x0 / 2, x1: w.x1 / 2, y0: w.y0 / 2, y1: w.y1 / 2 })));
      found = Object.values(labels).filter(Boolean);
    }
    let y0, y1, how;
    if (found.length) {
      const top = Math.min(...found.map((w) => w.y0));
      const hs = found.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
      const h = hs[Math.floor(hs.length / 2)];
      y0 = Math.max(0, Math.round(top - h * 4.2));
      y1 = Math.round(top - h * 0.1);
      how = "label";
    } else {
      y0 = Math.round(canvas.height * 0.19); y1 = Math.round(canvas.height * 0.26);
      how = "fraction";
    }
    const out = {};
    const digits = async (c, psm) => {
      await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: "0123456789.:," });
      return worker.recognize(c, {}, { blocks: true, text: true });
    };
    const texts = [];
    try {
      // 1) by column: each number sits left-aligned above its label; read each one alone
      if (found.length) {
        const cols = Object.entries(labels).filter(([, w]) => w).sort((a, b) => a[1].x0 - b[1].x0);
        for (let i = 0; i < cols.length; i++) {
          const [k, lab] = cols[i];
          const x0 = Math.max(0, Math.round(lab.x0 - canvas.width * 0.03));
          const x1 = i + 1 < cols.length ? Math.round(cols[i + 1][1].x0 - canvas.width * 0.02) : canvas.width;
          // three slightly different preparations, majority wins (one alone sometimes reads 7 as 1)
          const votes = [];
          for (const [scale, th] of [[2, 110], [3, 140], [2, null]]) {
            const r = await digits(prepStrip(canvas, x0, y0, x1 - x0, y1 - y0, scale, th), "7");
            const t = cleanToken(r.data.text.replace(/\s+/g, ""));
            const v = k === "km" ? fixDistance(t) : k === "dur" ? (RE_DUR.test(t) ? t : null) : RE_CAL.test(t) ? Number(t) : null;
            if (v != null) votes.push(v);
          }
          texts.push(`${k}: ${votes.join("/")}`);
          if (!votes.length) continue;
          const best = votes.slice().sort((a, b) => votes.filter((v) => v === b).length - votes.filter((v) => v === a).length)[0];
          out[k === "km" ? "km" : k === "dur" ? "duration" : "calories"] = best;
        }
      }
      // 2) the whole strip, by shape, for whatever is still missing
      var strip = prepStrip(canvas, 0, y0, canvas.width, y1 - y0);
      if (out.km == null || out.duration == null || out.calories == null) {
        const r = await digits(strip, "6");
        texts.push(r.data.text.trim());
        let rest = r.data.text;
        const dur = rest.match(/\b(\d{1,2}:\d{2}:\d{2})/) || rest.match(/\b(\d{1,2}:\d{2})(?!\d)/);
        if (dur) { if (out.duration == null) out.duration = dur[1]; rest = rest.replace(dur[1], " "); } // "01:34:12437" -> also frees "437"
        const km = rest.match(/\b(\d{1,3}[.,]\d{1,2})\b/);
        if (km) { if (out.km == null) out.km = toNum(km[1]); rest = rest.replace(km[1], " "); }
        const cal = rest.match(/\b(\d{1,5})\b/);
        if (cal && out.calories == null) out.calories = Number(cal[1]);
      }
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: "3", tessedit_char_whitelist: "" });
    }
    return { out, how, text: texts.join(" | "), stripUrl: strip.toDataURL("image/png") };
  }

  async function read(file, onProgress) {
    progress = onProgress;
    try {
      const worker = await getWorker();
      const canvas = await toCanvas(file);
      const r = await worker.recognize(canvas, {}, { blocks: true, text: true });
      const words = wordsOf(r.data);
      const fields = readRows(words);
      const big = await readBig(worker, canvas, words);
      Object.assign(fields, big.out);
      window.__ocrDebug = { fullText: r.data.text, stripText: big.text, stripHow: big.how, stripUrl: big.stripUrl, words };
      return { fields, debug: { fullText: r.data.text, stripText: big.text, stripHow: big.how, stripUrl: big.stripUrl } };
    } finally {
      progress = null;
    }
  }

  window.RunOCR = { read };
})();
