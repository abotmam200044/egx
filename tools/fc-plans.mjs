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

const FSTAT={"rsi":[50.796,18.94],"s20":[1.007,9.466],"s200":[14.478,32.265],"vol":[2.542,2.435],"dLo":[9.397,20.289],"mom21":[3.498,23.352],"mom63":[11.341,41.996]};
const FSPEC={5:[["rsi",1],["s20",1],["mom21",1]],21:[["mom21",-1],["vol",-1],["dLo",-1],["s200",-1]],63:[["mom63",-1],["s200",-1],["dLo",-1]]};
const FPCT={5:[-16.072,-5.252,-4.314,-3.851,-3.569,-3.356,-3.173,-3.021,-2.87,-2.735,-2.608,-2.494,-2.384,-2.284,-2.191,-2.102,-2.02,-1.939,-1.862,-1.783,-1.709,-1.637,-1.566,-1.498,-1.437,-1.374,-1.31,-1.253,-1.196,-1.138,-1.081,-1.024,-0.97,-0.914,-0.859,-0.806,-0.749,-0.695,-0.645,-0.595,-0.543,-0.49,-0.44,-0.391,-0.341,-0.298,-0.298,-0.298,-0.298,-0.298,-0.298,-0.283,-0.233,-0.183,-0.132,-0.079,-0.028,0.027,0.081,0.137,0.196,0.255,0.308,0.369,0.429,0.488,0.554,0.619,0.682,0.745,0.81,0.876,0.944,1.018,1.089,1.165,1.245,1.327,1.411,1.494,1.59,1.684,1.78,1.883,1.993,2.105,2.232,2.352,2.47,2.61,2.753,2.911,3.091,3.306,3.558,3.877,4.253,4.747,5.517,7.019,76.689],21:[-123.86,-8.94,-6.816,-5.608,-4.797,-4.22,-3.781,-3.398,-3.098,-2.827,-2.583,-2.37,-2.172,-1.999,-1.846,-1.695,-1.559,-1.435,-1.314,-1.205,-1.101,-1.003,-0.911,-0.828,-0.746,-0.668,-0.588,-0.518,-0.444,-0.375,-0.311,-0.249,-0.186,-0.128,-0.068,-0.012,0.039,0.09,0.137,0.187,0.238,0.283,0.325,0.367,0.41,0.45,0.49,0.531,0.57,0.608,0.645,0.682,0.72,0.755,0.79,0.827,0.863,0.899,0.937,0.97,1.003,1.037,1.07,1.104,1.136,1.17,1.203,1.235,1.27,1.304,1.336,1.37,1.403,1.435,1.469,1.502,1.537,1.571,1.606,1.645,1.68,1.716,1.754,1.794,1.836,1.883,1.927,1.974,2.021,2.067,2.106,2.106,2.106,2.11,2.163,2.235,2.317,2.444,2.621,2.999,8.092],63:[-91.279,-7.888,-5.729,-4.673,-3.987,-3.536,-3.183,-2.924,-2.652,-2.43,-2.223,-2.052,-1.895,-1.75,-1.62,-1.496,-1.381,-1.274,-1.172,-1.078,-0.992,-0.914,-0.836,-0.758,-0.689,-0.621,-0.555,-0.491,-0.43,-0.37,-0.313,-0.26,-0.206,-0.158,-0.109,-0.064,-0.017,0.028,0.073,0.117,0.16,0.201,0.242,0.278,0.316,0.353,0.389,0.423,0.456,0.492,0.525,0.557,0.591,0.624,0.655,0.683,0.712,0.742,0.773,0.801,0.831,0.86,0.891,0.92,0.949,0.977,1.006,1.034,1.062,1.091,1.12,1.15,1.179,1.182,1.182,1.182,1.203,1.232,1.264,1.296,1.327,1.357,1.389,1.423,1.462,1.502,1.544,1.589,1.636,1.687,1.739,1.806,1.879,1.965,2.064,2.176,2.328,2.511,2.786,3.645,6.135]};

/* الدرجة المقاسة (نفس أرقام index.html بالحرف): مزيج ميزات مرتّب على توزيعه
   التاريخي. بتتحسب على آخر شمعة لكل سهم، والرتبة من FPCT. */
function feats(C, n) {
  if (n < 264) return null;
  let g = 0, l = 0;
  for (let k = n - 14; k < n; k++) { const d = C[k] - C[k - 1]; if (d > 0) g += d; else l -= d; }
  const rsi = (g + l) === 0 ? 50 : 100 * g / (g + l);
  const mav = (p) => { let s = 0; for (let k = n - p; k < n; k++) s += C[k]; return s / p; };
  let lo = Infinity; for (let k = n - 20; k < n; k++) if (C[k] < lo) lo = C[k];
  let s = 0, q = 0;
  for (let k = n - 20; k < n; k++) { const r = Math.log(C[k] / C[k - 1]); s += r; q += r * r; }
  const mm = s / 20, vol = Math.sqrt(Math.max(0, q / 20 - mm * mm)) * 100;
  return { rsi, s20: (C[n - 1] / mav(20) - 1) * 100, s200: (C[n - 1] / mav(200) - 1) * 100,
    vol, dLo: (C[n - 1] / lo - 1) * 100, mom21: (C[n - 1] / C[n - 22] - 1) * 100, mom63: (C[n - 1] / C[n - 64] - 1) * 100 };
}
function compOf(f, H) {
  const sp = FSPEC[H]; if (!sp || !f) return null;
  let z = 0;
  for (const [k, sg] of sp) { const s = FSTAT[k]; if (!s || !Number.isFinite(f[k])) return null; z += sg * (f[k] - s[0]) / s[1]; }
  return z;
}
function pctOf(z, H) {
  const br = FPCT[H]; if (z == null || !br) return null;
  if (z <= br[0]) return 0; if (z >= br[100]) return 100;
  let lo = 0, hi = 100;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (br[mid] <= z) lo = mid; else hi = mid; }
  const span = br[hi] - br[lo] || 1;
  return Math.round((lo + (z - br[lo]) / span) * 10) / 10;
}
/* HS = [1,2,3,4,5,21,63] — 1..4 جلسات بياخدوا مزيج الزخم (القياس الوحيد المتاح عليهم)،
   وهو ضعيف (t≈1.8) فبيتعرض كدرجة مش كوعد. */
function scoreRow(C, n) {
  const f = feats(C, n);
  const z5 = compOf(f, 5), z21 = compOf(f, 21), z63 = compOf(f, 63);
  const m = pctOf(z5, 5);
  return {
    sc: [m, m, m, m, m, pctOf(z21, 21), pctOf(z63, 63)],
    cz: [z5, z5, z5, z5, z5, z21, z63]
  };
}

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
  .filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'plans.json' && f !== 'refresh.json' && f !== 'accuracy.json' && f !== 'edges.json')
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
  stocks[String(d.t || f.slice(0, -5)).toUpperCase()] = { to: d.to, n: A.n, sd, p, sc: scoreRow(A.C, A.n).sc, cz: scoreRow(A.C, A.n).cz };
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
