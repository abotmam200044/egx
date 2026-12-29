/* ============================================================
   fc-plans.mjs — يبني fc/plans.json من سلسلات fc/

   نفس الباك-تيست اللي في صفحة السهم بالحرف، على أربع آفاق:
   1 و5 و21 و63 جلسة. لكل سهم ولكل أفق بيطلع:
     • نسبة النوافذ اللي الإغلاق قفل فيها فوق سقف المدى  (above)
     • نسبة اللي قفل تحت أرضية المدى                    (below)
     • عدد النوافذ الصالحة                              (tot)
   من نفس المدى 80% ونفس σ (آخر 252 عائد لوغاريتمي) ونفس
   استبعاد النافذة اللي فيها فجوة تقويمية أكبر من الضعف.

   مين بيستهلكه: صفحة الصفقات (الترتيب بدرجة الموديل على 1/5/21 جلسة)
   وسطر الاتجاه في كروت الخطة. الأرقام لازم تفضل مطابقة للي صفحة السهم
   بتحسبه من السلسلة نفسها، فالباك-تيست هنا هو نسخة حرفية من fcBacktest.

   أقل من 60 نافذة = مفيش نسبة (null) والسهم مش بيظهر في القايمة.
   السهم اللي سلسلته أقصر من 253 جلسة بيطلع بـ sd = null وtot = 0.

   الكتابة: لو المحتوى المحسوب مطابق للموجود في fc/plans.json (نفس الأسهم
   ونفس الأرقام)، الملف مش بيتكتب خالص — فإعادة التشغيل من غير جلسة جديدة
   مش بتعمل أي تغيير ولا كوميت. لو في تغيير، بيتكتب بـ built = تاريخ القاهرة.

   الاستخدام: node tools/fc-plans.mjs
              node tools/fc-plans.mjs --force   # يكتب حتى لو مفيش تغيير
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const OUT = path.join(FC, 'plans.json');

const LOOK = 252, Z = 1.2816, MINWIN = 60, HS = [1, 2, 3, 4, 5, 21, 63];
const FORCE = process.argv.includes('--force');

const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const r1 = (x) => +x.toFixed(1);

/* السلسلة زي ما هي في ملف السهم: "yyyymmdd:سعر*1000" مفصولة بفواصل */
function parseSeries(s) {
  const parts = String(s || '').split(',');
  const n = parts.length;
  const D = new Int32Array(n), C = new Float64Array(n), DAY = new Float64Array(n), R = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = parts[i].indexOf(':');
    const d = Number(parts[i].slice(0, k));
    D[i] = d;
    C[i] = Number(parts[i].slice(k + 1)) / 1000;
    DAY[i] = Date.UTC(Math.floor(d / 10000), (Math.floor(d / 100) % 100) - 1, d % 100) / 86400000;
    if (i) R[i] = Math.log(C[i] / C[i - 1]);
  }
  return { D, C, DAY, R, n };
}

/* نسخة حرفية من fcBacktest في index.html — أي تغيير في واحدة لازم يتعمل في التانية */
function backtest(A, H) {
  const n = A.n;
  let above = 0, below = 0, tot = 0, excl = 0;
  if (n < LOOK + H + 1) return { above: 0, below: 0, tot: 0, excl: 0 };
  let sum = 0, sq = 0;
  for (let k = 1; k <= LOOK; k++) { sum += A.R[k]; sq += A.R[k] * A.R[k]; }
  for (let i = LOOK; i <= n - 1 - H; i++) {
    if (i > LOOK) { sum += A.R[i] - A.R[i - LOOK]; sq += A.R[i] * A.R[i] - A.R[i - LOOK] * A.R[i - LOOK]; }
    const mean = sum / LOOK;
    const sd = Math.sqrt(Math.max(0, sq / LOOK - mean * mean));
    if (A.DAY[i + H] - A.DAY[i - LOOK + 1] > (LOOK + H) * 2) { excl++; continue; }
    const lo = A.C[i] * Math.exp(-Z * sd * Math.sqrt(H));
    const hi = A.C[i] * Math.exp(Z * sd * Math.sqrt(H));
    const close = A.C[i + H];
    tot++;
    if (close >= lo && close <= hi) continue;
    if (close < lo) below++; else above++;
  }
  return { above, below, tot, excl };
}

function planFor(A) {
  let sum = 0, sq = 0;
  for (let i = A.n - LOOK; i < A.n; i++) { sum += A.R[i]; sq += A.R[i] * A.R[i]; }
  const mean = sum / LOOK;
  const sd = Math.sqrt(Math.max(0, sq / LOOK - mean * mean));
  const p = HS.map((H) => {
    const bt = backtest(A, H);
    return [
      bt.tot ? r1((bt.above / bt.tot) * 100) : null,
      bt.tot ? r1((bt.below / bt.tot) * 100) : null,
      bt.tot
    ];
  });
  return { sd: +(sd * 100).toFixed(2), p };
}

const files = fs.readdirSync(FC)
  .filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'plans.json' && f !== 'refresh.json')
  .sort();

const stocks = {};
let skipped = 0;
for (const f of files) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { skipped++; continue; }
  if (!d || typeof d.s !== 'string' || !d.s) { skipped++; continue; }
  const A = parseSeries(d.s);
  if (!A.n) { skipped++; continue; }
  const { sd, p } = planFor(A);
  stocks[String(d.t || f.slice(0, -5)).toUpperCase()] = { to: d.to, n: A.n, sd, p };
}

const out = { built: today(), z: Z, look: LOOK, minwin: MINWIN, hs: HS, stocks };

/* مفيش تغيير = مفيش كتابة: بنقارن كل حاجة ما عدا built، فالملف بيحتفظ بتاريخ بنائه الأصلي */
let same = false;
try {
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  same = prev && prev.z === out.z && prev.look === out.look && prev.minwin === out.minwin
    && JSON.stringify(prev.hs) === JSON.stringify(out.hs)
    && JSON.stringify(prev.stocks) === JSON.stringify(out.stocks);
} catch { same = false; }

if (same && !FORCE) {
  console.log('plans: unchanged — ' + Object.keys(stocks).length + ' stocks (' + skipped + ' skipped), file left as is');
} else {
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log('plans: wrote ' + Object.keys(stocks).length + ' stocks (' + skipped + ' skipped), ' + fs.statSync(OUT).size + ' bytes');
}
