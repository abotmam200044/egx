/* ============================================================
   fc-snapshot.mjs — لمحة فنية لكل سهم، للسطر اللي بيقراه الموديل كل ليلة

   بيقرا نفس سلسلات fc/ + fc/plans.json، وبيكتب fc/snap/<تاريخ>.json:
   لكل سهم: آخر إغلاق، مكانه من متوسطات 20/50/200، RSI14، بعده عن أعلى
   وأدنى 20 جلسة بالنسبة المئوية، التقلب اليومي المقاس، سجل الأربع آفاق من
   plans.json، والدرجة والاتجاه على كل أفق، والإشارات اللي اشتغلت النهاردة
   من اللي عدّت القياس في fc-signals.mjs.

   الحجم: ~200 بايت للسهم، يعني ~45 كيلوبايت للسوق كله — قراية واحدة.

   الاستخدام: node tools/fc-snapshot.mjs
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const OUT = path.join(FC, 'snap');

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

const parse = (s) => {
  const parts = String(s || '').split(',');
  const n = parts.length;
  const C = new Float64Array(n);
  for (let i = 0; i < n; i++) { const k = parts[i].indexOf(':'); C[i] = +parts[i].slice(k + 1) / 1000; }
  return { C, n };
};
const sma = (C, i, w) => { if (i - w + 1 < 0) return null; let s = 0; for (let k = i - w + 1; k <= i; k++) s += C[k]; return s / w; };
const rsi = (C, i, w = 14) => {
  if (i < w) return null;
  let u = 0, d = 0;
  for (let k = i - w + 1; k <= i; k++) { const x = C[k] - C[k - 1]; if (x > 0) u += x; else d -= x; }
  if (u + d === 0) return 50;
  return (u / (u + d)) * 100;
};

const plans = JSON.parse(fs.readFileSync(path.join(FC, 'plans.json'), 'utf8'));
const HS = plans.hs;
const files = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f)).sort();

const stocks = {};
let skipped = 0, maxTo = 0;
for (const f of files) {
  const sym = f.slice(0, -5);
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { skipped++; continue; }
  if (!d || typeof d.s !== 'string') { skipped++; continue; }
  const { C, n } = parse(d.s);
  if (n < 60) { skipped++; continue; }
  const i = n - 1;
  const s20 = sma(C, i, 20), s50 = sma(C, i, 50), s200 = sma(C, i, 200), r = rsi(C, i);
  let hi = -Infinity, lo = Infinity;
  for (let k = i - 20; k < i; k++) { if (C[k] > hi) hi = C[k]; if (C[k] < lo) lo = C[k]; }
  const p = C[i];
  const row = plans.stocks[sym];
  const sig = [];
  if (s50 != null && s200 != null && p > s50 && s50 > s200) sig.push('trend_up');
  if (s50 != null && s200 != null && p < s50 && s50 < s200) sig.push('trend_dn');
  if (r != null && r > 55) sig.push('rsi_up');
  if (r != null && r < 45) sig.push('rsi_dn');
  if (p >= hi) sig.push('brk_up');
  if (p <= lo) sig.push('brk_dn');
  if (s20 != null && p > s20) sig.push('above20');
  if (s20 != null && p < s20) sig.push('below20');

  stocks[sym] = {
    p: r2(p),
    s20: s20 == null ? null : r1((p / s20 - 1) * 100),
    s50: s50 == null ? null : r1((p / s50 - 1) * 100),
    s200: s200 == null ? null : r1((p / s200 - 1) * 100),
    rsi: r == null ? null : r1(r),
    dHi: r1((p / hi - 1) * 100),
    dLo: r1((p / lo - 1) * 100),
    sd: row ? row.sd : null,
    rec: row ? row.p : null,
    sig
  };
  if (d.to > maxTo) maxTo = d.to;
}

const out = {
  date: maxTo,
  built: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
  hs: HS,
  fields: 'p=close, s20/s50/s200=% from MA, rsi=RSI14, dHi/dLo=% from 20d high/low, sd=daily vol %, rec=[above,below,n] per horizon in hs, sig=fired signals',
  stocks
};

fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, String(maxTo) + '.json');
const body = JSON.stringify(out);
let same = false;
try { same = fs.readFileSync(file, 'utf8') === body; } catch { same = false; }
if (same) console.log('snap: unchanged — ' + Object.keys(stocks).length + ' stocks, ' + body.length + ' bytes');
else { fs.writeFileSync(file, body); console.log('snap: wrote ' + path.relative(ROOT, file) + ' — ' + Object.keys(stocks).length + ' stocks, ' + body.length + ' bytes'); }
