/* ============================================================
   fc-streak.mjs — استمرارية السهم في القايمة

   الدرجة المقاسة دالة على تاريخ الأسعار بس، فبنقدر نرجع بالترتيب
   لآخر خمس جلسات بنفس الطريقة بالظبط. اللي بيطلع: كام جلسة ورا
   بعض السهم قعد في أول TOPN لكل أفق، وأحسن ترتيب وصله في الفترة.

   مفيش تخزين تاريخي مطلوب، ومفيش أي معلومة من المستقبل.
   المخرجات: fc/streak.json
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const FILES = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f));
const FSTAT = {"rsi":[50.782,18.936],"s20":[1.004,9.46],"s200":[14.434,32.257],"vol":[2.541,2.433],"dLo":[9.388,20.27],"mom21":[3.481,23.334],"mom63":[11.295,41.97],"ret5":[0.496,6.876]};
const FSPEC = {5:[["rsi",1],["s20",1],["ret5",1]],21:[["rsi",-1]],63:[["mom63",-1],["s200",-1]]};
const HS = [5, 21, 63];
const TOPN = 15;
const BACK = 5;            /* كام جلسة نرجع بالظبط */

function load(f) {
  const j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8'));
  const p = String(j.s || '').split(',');
  const n = p.length, D = new Int32Array(n), C = new Float64Array(n);
  for (let i = 0; i < n; i++) { const k = p[i].indexOf(':'); D[i] = +p[i].slice(0, k); C[i] = +p[i].slice(k + 1) / 1000; }
  return { D, C, n, sym: f.replace('.json', '') };
}
const ma = (C, i, p) => { if (i < p - 1) return null; let s = 0; for (let k = i - p + 1; k <= i; k++) s += C[k]; return s / p; };
function rsi(C, i, p = 14) { let g = 0, l = 0; for (let k = i - p + 1; k <= i; k++) { const d = C[k] - C[k - 1]; if (d > 0) g += d; else l -= d; } return g + l === 0 ? 50 : 100 * g / (g + l); }
function sdOf(C, i, p = 20) { let s = 0, q = 0; for (let k = i - p + 1; k <= i; k++) { const r = Math.log(C[k] / C[k - 1]); s += r; q += r * r; } const m = s / p; return Math.sqrt(Math.max(0, q / p - m * m)); }
function comp(C, i, H) {
  const m20 = ma(C, i, 20), m200 = ma(C, i, 200), v = sdOf(C, i, 20);
  if (m200 == null || v == null) return null;
  let lo = Infinity; for (let k = i - 19; k <= i; k++) if (C[k] < lo) lo = C[k];
  const f = { rsi: rsi(C, i), s20: (C[i] / m20 - 1) * 100, s200: (C[i] / m200 - 1) * 100,
    vol: v * 100, dLo: (C[i] / lo - 1) * 100, mom21: (C[i] / C[i - 21] - 1) * 100, mom63: (C[i] / C[i - 63] - 1) * 100 ,ret5: (C[i] / C[i - 5] - 1) * 100};
  let z = 0;
  for (const [k, sg] of FSPEC[H]) { if (!Number.isFinite(f[k])) return null; z += sg * (f[k] - FSTAT[k][0]) / FSTAT[k][1]; }
  return z;
}

/* كل الأسهم: مصفوفة (سهم × جلسة) للدرجة */
const stocks = [];
let dates = null;
for (const f of FILES) {
  let A; try { A = load(f); } catch { continue; }
  if (A.n < 264) continue;
  if (!dates) dates = A.D;
  const sc = {};
  for (const H of HS) {
    const col = [];
    for (let b = 0; b < BACK; b++) { const i = A.n - 1 - b; col.push(i < 63 ? null : comp(A.C, i, H)); }
    sc[H] = col;
  }
  stocks.push({ sym: A.sym, sc, D: A.D[A.n - 1] });
}
if (!stocks.length) { console.error('no data'); process.exit(1); }
const lastD = Math.max(...stocks.map((s) => s.D));

const out = { date: lastD, back: BACK, topN: TOPN, dates: [], hs: {} };
/* تواريخ الجلسات الخمس من أطول سلسلة */
{
  let best = null;
  for (const f of FILES) { try { const A = load(f); if (A.D[A.n - 1] === lastD && (!best || A.n > best.n)) best = A; } catch {} }
  for (let b = BACK - 1; b >= 0; b--) out.dates.push(best.D[best.n - 1 - b]);
}

for (const H of HS) {
  const tops = [];
  for (let b = 0; b < BACK; b++) {
    const ok = stocks.filter((s) => s.sc[H][b] != null);
    const ranked = ok.sort((x, y) => y.sc[H][b] - x.sc[H][b]).slice(0, TOPN);
    tops.push(new Map(ranked.map((r, i) => [r.sym, i + 1])));
  }
  const map = {};
  for (const s of stocks) {
    const hist = tops.map((m) => m.get(s.sym) || 0);   /* 0 = مش في القايمة */
    if (!hist[0]) continue;                            /* مش في قايمة الجلسة الأخيرة */
    let st = 0;
    for (let b = 0; b < BACK; b++) { if (hist[b]) st++; else break; }
    const rk = hist.filter(Boolean);
    map[s.sym] = { st, rk: hist[0], best: Math.min(...rk), was: hist.slice(1) };
  }
  out.hs[H] = map;
  const longest = Object.entries(map).sort((a, b) => b[1].st - a[1].st).slice(0, 4).map(([k, v]) => `${k}:${v.st}`);
  console.error(`H=${H} longest ${longest.join(' ')}`);
}
fs.writeFileSync(path.join(FC, 'streak.json'), JSON.stringify(out));
console.log('wrote streak.json', fs.statSync(path.join(FC, 'streak.json')).size, 'date', out.date, 'dates', out.dates.join(','));
