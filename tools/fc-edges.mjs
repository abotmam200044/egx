/* fc-edges.mjs — أي ميزة فعلاً بتفرق؟ cross-sectional walk-forward
   لكل يوم: نرتب الأسهم على الميزة، نقسم 5 مجموعات، ونقيس العائد الحقيقي
   بعد H جلسة لكل مجموعة. الميزة اللي بتفرق لازم تطلع متدرجة (Q1<Q5). */
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const HS = [5, 21, 63];
const files = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f));

function load(f) {
  const j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8'));
  const parts = String(j.s || '').split(',');
  const n = parts.length, D = new Int32Array(n), C = new Float64Array(n);
  for (let i = 0; i < n; i++) { const k = parts[i].indexOf(':'); D[i] = +parts[i].slice(0, k); C[i] = +parts[i].slice(k + 1) / 1000; }
  return { D, C, n };
}
function rsi(C, i, p = 14) {
  if (i < p + 1) return null;
  let g = 0, l = 0;
  for (let k = i - p + 1; k <= i; k++) { const d = C[k] - C[k - 1]; if (d > 0) g += d; else l -= d; }
  if (g + l === 0) return 50;
  return 100 * g / (g + l);
}
const ma = (C, i, p) => { if (i < p - 1) return null; let s = 0; for (let k = i - p + 1; k <= i; k++) s += C[k]; return s / p; };
const sdOf = (C, i, p = 20) => { if (i < p) return null; let s = 0, q = 0; for (let k = i - p + 1; k <= i; k++) { const r = Math.log(C[k] / C[k - 1]); s += r; q += r * r; } const m = s / p; return Math.sqrt(Math.max(0, q / p - m * m)); };

const FEATS = ['rsi', 'dHi', 'dLo', 's20', 's50', 's200', 'vol', 'mom5', 'mom21', 'mom63'];
const rows = [];
for (const f of files) {
  let A; try { A = load(f); } catch { continue; }
  const sym = f.replace('.json', '');
  for (let i = 260; i < A.n; i++) {
    const C = A.C;
    const r = rsi(C, i), m20 = ma(C, i, 20), m50 = ma(C, i, 50), m200 = ma(C, i, 200), v = sdOf(C, i, 20);
    if (r == null || m200 == null || v == null) continue;
    let hi = -Infinity, lo = Infinity;
    for (let k = i - 19; k <= i; k++) { if (C[k] > hi) hi = C[k]; if (C[k] < lo) lo = C[k]; }
    rows.push({ d: A.D[i], sym, i, p: C[i],
      rsi: r, dHi: (C[i] / hi - 1) * 100, dLo: (C[i] / lo - 1) * 100,
      s20: (C[i] / m20 - 1) * 100, s50: (C[i] / m50 - 1) * 100, s200: (C[i] / m200 - 1) * 100,
      vol: v * 100, mom5: (C[i] / C[i - 5] - 1) * 100, mom21: (C[i] / C[i - 21] - 1) * 100, mom63: (C[i] / C[i - 63] - 1) * 100,
      fwd: {} });
  }
}
// forward returns
const bySym = new Map();
for (const r of rows) { if (!bySym.has(r.sym)) bySym.set(r.sym, new Map()); bySym.get(r.sym).set(r.i, r); }
for (const f of files) {
  const sym = f.replace('.json', ''); const m = bySym.get(sym); if (!m) continue;
  let A; try { A = load(f); } catch { continue; }
  for (const r of m.values()) for (const H of HS) { const j = r.i + H; if (j < A.n) r.fwd[H] = (A.C[j] / A.C[r.i] - 1) * 100; }
}
// group by date
const byDate = new Map();
for (const r of rows) { if (!byDate.has(r.d)) byDate.set(r.d, []); byDate.get(r.d).push(r); }
const dates = [...byDate.keys()].sort((a, b) => a - b);
const out = {};
for (const H of HS) {
  out[H] = {};
  for (const ft of FEATS) {
    const buckets = [[], [], [], [], []];
    for (const d of dates) {
      const day = byDate.get(d).filter((r) => r.fwd[H] != null);
      if (day.length < 30) continue;
      const sorted = [...day].sort((a, b) => a[ft] - b[ft]);
      sorted.forEach((r, k) => { const b = Math.min(4, Math.floor(k * 5 / sorted.length)); buckets[b].push(r.fwd[H]); });
    }
    const stat = buckets.map((b) => ({ n: b.length, m: b.length ? +(b.reduce((s, x) => s + x, 0) / b.length).toFixed(2) : null }));
    const spread = stat[0].m != null && stat[4].m != null ? +(stat[4].m - stat[0].m).toFixed(2) : null;
    out[H][ft] = { q: stat.map((x) => x.m), n: stat.map((x) => x.n), spread };
  }
  console.error('H=' + H + ' ' + FEATS.map((f) => f + ':' + out[H][f].spread).join('  '));
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
fs.writeFileSync(path.join(FC, 'edges.json'), JSON.stringify({ built: today, method: 'cross-sectional quintiles per date, walk-forward', hs: out }));
console.log('rows', rows.length, 'dates', dates.length);
