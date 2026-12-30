/* ============================================================
   fc-rank.mjs — اللي اتغير في الترتيب بين آخر جلستين

   الدرجة المقاسة دالة على تاريخ الأسعار بس، فبنقدر نحسب ترتيب
   الجلسة اللي فاتت بنفس الطريقة بالظبط ونقارن. مفيش تخزين تاريخي
   مطلوب، ومفيش أي معلومة من المستقبل.

   المخرجات: fc/rank.json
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

const rows = [];
let lastD = 0;
for (const f of FILES) {
  let A; try { A = load(f); } catch { continue; }
  if (A.n < 264) continue;
  lastD = Math.max(lastD, A.D[A.n - 1]);
  const now = {}, prev = {};
  for (const H of HS) { now[H] = comp(A.C, A.n - 1, H); prev[H] = comp(A.C, A.n - 2, H); }
  rows.push({ sym: A.sym, now, prev });
}
const out = { date: lastD, prev: 0, topN: TOPN, hs: {} };
/* تاريخ الجلسة السابقة من أطول سلسلة */
for (const f of FILES) { try { const A = load(f); if (A.D[A.n - 1] === lastD && A.n >= 2) { out.prev = A.D[A.n - 2]; break; } } catch {} }
for (const H of HS) {
  const a = rows.filter((r) => r.now[H] != null).sort((x, y) => y.now[H] - x.now[H]).slice(0, TOPN).map((r) => r.sym);
  const b = rows.filter((r) => r.prev[H] != null).sort((x, y) => y.prev[H] - x.prev[H]).slice(0, TOPN).map((r) => r.sym);
  const setA = new Set(a), setB = new Set(b);
  out.hs[H] = { now: a, prev: b, in: a.filter((s) => !setB.has(s)), out: b.filter((s) => !setA.has(s)) };
  console.error(`H=${H} in=${out.hs[H].in.join(',') || '-'} out=${out.hs[H].out.join(',') || '-'}`);
}
fs.writeFileSync(path.join(FC, 'rank.json'), JSON.stringify(out));
console.log('wrote rank.json', fs.statSync(path.join(FC, 'rank.json')).size, 'date', out.date, 'prev', out.prev);
