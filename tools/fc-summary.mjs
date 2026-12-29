/* ============================================================
   fc-summary.mjs — يبني fc/summary.json من سلسلات fc/

   نفس موديل شاشة الذهب: مدى 80% على 21 جلسة من تقلب السهم نفسه
   (σ لآخر 252 عائد لوغاريتمي)، وسجل الطريقة على نفس السلسلة
   (كام نافذة احتوى مداها الإغلاق الفعلي).

   السهم اللي سلسلته أقصر من 274 جلسة (252 + 21 + 1)، أو تقلبه صفر
   (سلسلة واقفة)، مالوش مدى — بيتشال من الملخص، والصفحة بتقول
   «مش معروف» بدل ما تخترع رقم.

   الاستخدام: node tools/fc-summary.mjs
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');

const LOOK = 252, H = 21, Z = 1.2816;

const pstdev = (a) => {
  if (a.length < 2) return 0;
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / a.length);
};

const r2 = (x) => Math.round(x * 100) / 100;

const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const toDate = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));

function summarise(series) {
  const dates = series.map((p) => p[0]);
  const cl = series.map((p) => p[1]);
  const n = cl.length;
  if (n < LOOK + H + 1) return null;

  const ret = new Array(n - 1);
  for (let i = 1; i < n; i++) ret[i - 1] = Math.log(cl[i] / cl[i - 1]);

  const sd = r2(pstdev(ret.slice(-LOOK)) * 100);
  if (!(sd > 0)) return null;                 /* سلسلة واقفة: مفيش تقلب يتقاس */

  /* مدى كل نافذة مقابل المتوسط — عشان نستبعد النافذة اللي فجوّتها تقويمية شاذة */
  const spans = [];
  for (let i = LOOK; i < n - H; i++) spans.push((toDate(dates[i + H]) - toDate(dates[i])) / 86400000);
  const med = spans.slice().sort((a, b) => a - b)[Math.floor(spans.length / 2)] || 1;

  let tot = 0, hits = 0, ex = 0, wf = 0, wl = 0;
  let k = 0;
  for (let i = LOOK; i < n - H; i++, k++) {
    if (spans[k] > 2 * med) { ex++; continue; }
    const sig = pstdev(ret.slice(i - LOOK, i));
    const lo = cl[i] * Math.exp(-Z * sig * Math.sqrt(H));
    const hi = cl[i] * Math.exp(Z * sig * Math.sqrt(H));
    const c = cl[i + H];
    tot++;
    if (c >= lo && c <= hi) hits++;
    if (!wf) wf = dates[i];
    wl = dates[i + H];
  }
  if (!tot) return null;

  return {
    n,
    f: Number(dates[0]),
    to: Number(dates[n - 1]),
    lc: cl[n - 1],
    sd,
    tot,
    hits,
    ex,
    wf: Number(wf),
    wl: Number(wl)
  };
}

function main() {
  const files = fs.readdirSync(FC).filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'refresh.json').sort();
  const stocks = {};
  let skipped = 0;
  for (const f of files) {
    const sym = f.slice(0, -5);
    let d;
    try { d = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { skipped++; continue; }
    if (!d || typeof d.s !== 'string') { skipped++; continue; }
    const series = d.s.split(',').map((p) => {
      const i = p.indexOf(':');
      return [p.slice(0, i), Number(p.slice(i + 1)) / 1000];
    }).filter((p) => p[0].length === 8 && isFinite(p[1]) && p[1] > 0);
    const s = summarise(series);
    if (!s) { skipped++; continue; }
    stocks[sym] = s;
  }
  const out = { built: today(), look: LOOK, h: H, z: Z, stocks };
  fs.writeFileSync(path.join(FC, 'summary.json'), JSON.stringify(out));
  console.log('summary: ' + Object.keys(stocks).length + ' stocks, ' + skipped + ' without a forecast');
}

main();
