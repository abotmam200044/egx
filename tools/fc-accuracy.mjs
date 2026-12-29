/* ============================================================
   fc-accuracy.mjs — بيقيس الموديل نفسه، مش بيوصفه

   السؤال: الدرجة اللي الصفحة بتعرضها (score = 50 + (above-10)*2)
   هل بتفرق فعلاً في اللي بيحصل بعدها؟ الباك-تيست هنا walk-forward:
   عند يوم t بنحسب above من نوافذ خلصت قبل t بس (i+H <= t)، وبعدين
   بنقيس العائد الحقيقي من t لـ t+H. مفيش أي معلومة من المستقبل.

   كمان بيقيس معايرة المدى: نسبة المرات اللي الإغلاق قفل فيها جوه
   مدى 80% (المفروض 80% لو العوائد طبيعية).

   المخرجات: fc/accuracy.json
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const OUT = path.join(FC, 'accuracy.json');
const LOOK = 252, Z = 1.2816, MINWIN = 60, HS = [1, 5, 21, 63];

function parseSeries(s) {
  const parts = String(s || '').split(',');
  const n = parts.length;
  const C = new Float64Array(n), R = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = parts[i].indexOf(':');
    C[i] = Number(parts[i].slice(k + 1)) / 1000;
    if (i) R[i] = Math.log(C[i] / C[i - 1]);
  }
  return { C, R, n };
}

const scoreOf = (above) => Math.max(0, Math.min(100, 50 + (above - 10) * 2));

const files = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f));
const res = {};
for (const H of HS) {
  const bins = new Map(); // bucket index -> {n, sum, pos}
  let inside = 0, aboveAll = 0, belowAll = 0, totAll = 0;
  for (const f of files) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { continue; }
    const A = parseSeries(j.s);
    if (A.n < LOOK + H + 1) continue;
    // rolling mean/sd over LOOK log-returns (same as fc-plans)
    let sum = 0, sq = 0;
    for (let k = 1; k <= LOOK; k++) { sum += A.R[k]; sq += A.R[k] * A.R[k]; }
    // per-window outcome flag at index i (1 = above, -1 = below, 0 = inside)
    const flag = new Int8Array(A.n);
    const sdAt = new Float64Array(A.n);
    for (let i = LOOK; i <= A.n - 1 - H; i++) {
      if (i > LOOK) { sum += A.R[i] - A.R[i - LOOK]; sq += A.R[i] * A.R[i] - A.R[i - LOOK] * A.R[i - LOOK]; }
      const mean = sum / LOOK;
      const sd = Math.sqrt(Math.max(0, sq / LOOK - mean * mean));
      sdAt[i] = sd;
      const lo = A.C[i] * Math.exp(-Z * sd * Math.sqrt(H));
      const hi = A.C[i] * Math.exp(Z * sd * Math.sqrt(H));
      const c = A.C[i + H];
      flag[i] = c < lo ? -1 : (c > hi ? 1 : 0);
    }
    // prefix sums of above / total over window indices
    const pa = new Int32Array(A.n + 1), pt = new Int32Array(A.n + 1);
    for (let i = LOOK; i < A.n; i++) { pa[i + 1] = pa[i] + (flag[i] === 1 ? 1 : 0); pt[i + 1] = pt[i] + (flag[i] !== 0 || (i >= LOOK && i <= A.n - 1 - H) ? 1 : 0); }
    for (let t = LOOK + MINWIN - 1 + H; t <= A.n - 1 - H; t++) {
      const hiI = t - H;                      // last window whose outcome is known at t
      const nw = hiI - LOOK + 1;
      if (nw < MINWIN) continue;
      const above = (pa[hiI + 1] - pa[LOOK]) / nw * 100;
      // range containment for this t
      const sd = sdAt[t];
      if (!(sd > 0)) continue;
      const lo = A.C[t] * Math.exp(-Z * sd * Math.sqrt(H));
      const hi = A.C[t] * Math.exp(Z * sd * Math.sqrt(H));
      const fw = A.C[t + H];
      totAll++;
      if (fw > hi) aboveAll++; else if (fw < lo) belowAll++; else inside++;
      const ret = (fw / A.C[t] - 1) * 100;
      const b = Math.min(9, Math.floor(scoreOf(above) / 10));
      const cur = bins.get(b) || { n: 0, sum: 0, pos: 0 };
      cur.n++; cur.sum += ret; if (ret > 0) cur.pos++;
      bins.set(b, cur);
    }
  }
  const rows = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([b, v]) => ({
    scoreLo: b * 10, scoreHi: b * 10 + 9, n: v.n,
    meanRet: +(v.sum / v.n).toFixed(2), hit: +(v.pos / v.n * 100).toFixed(1)
  }));
  const allN = rows.reduce((s, r) => s + r.n, 0);
  const allMean = +(rows.reduce((s, r) => s + r.meanRet * r.n, 0) / allN).toFixed(2);
  const top = rows.filter((r) => r.scoreLo >= 60);
  const rest = rows.filter((r) => r.scoreLo < 60);
  const wmean = (a) => a.length ? +(a.reduce((s, r) => s + r.meanRet * r.n, 0) / a.reduce((s, r) => s + r.n, 0)).toFixed(2) : null;
  const wh = (a) => a.length ? +(a.reduce((s, r) => s + r.hit * r.n, 0) / a.reduce((s, r) => s + r.n, 0)).toFixed(1) : null;
  res[H] = {
    n: allN, baseRet: allMean,
    calibration: { inside: +(inside / totAll * 100).toFixed(1), above: +(aboveAll / totAll * 100).toFixed(1), below: +(belowAll / totAll * 100).toFixed(1) },
    rows,
    top: { n: top.reduce((s, r) => s + r.n, 0), meanRet: wmean(top), hit: wh(top) },
    rest: { n: rest.reduce((s, r) => s + r.n, 0), meanRet: wmean(rest), hit: wh(rest) }
  };
  res[H].edge = res[H].top.meanRet != null && res[H].rest.meanRet != null ? +(res[H].top.meanRet - res[H].rest.meanRet).toFixed(2) : null;
  console.error(`H=${H} n=${allN} base=${allMean}% top=${res[H].top.meanRet}% rest=${res[H].rest.meanRet}% edge=${res[H].edge} inside=${res[H].calibration.inside}%`);
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
fs.writeFileSync(OUT, JSON.stringify({ built: today, method: 'walk-forward; above computed from windows with i+H<=t; no lookahead', look: LOOK, z: Z, minwin: MINWIN, hs: res }, null, 0));
console.log('wrote', OUT, fs.statSync(OUT).size, 'bytes');
