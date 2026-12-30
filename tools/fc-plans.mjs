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

const FSTAT={"rsi":[50.782,18.936],"s20":[1.004,9.46],"s200":[14.434,32.257],"vol":[2.541,2.433],"dLo":[9.388,20.27],"mom21":[3.481,23.334],"mom63":[11.295,41.97],"ret5":[0.496,6.876]};
const FSPEC={5:[["rsi",1],["s20",1],["ret5",1]],21:[["rsi",-1]],63:[["mom63",-1],["s200",-1]]};
const FPCT={5:[-16.08,-5.253,-4.315,-3.852,-3.567,-3.355,-3.173,-3.02,-2.869,-2.733,-2.607,-2.493,-2.383,-2.283,-2.19,-2.101,-2.019,-1.938,-1.862,-1.783,-1.709,-1.636,-1.566,-1.497,-1.437,-1.374,-1.311,-1.254,-1.196,-1.138,-1.081,-1.024,-0.971,-0.914,-0.859,-0.806,-0.75,-0.695,-0.645,-0.596,-0.544,-0.49,-0.44,-0.391,-0.342,-0.297,-0.297,-0.297,-0.297,-0.297,-0.297,-0.283,-0.233,-0.186,-0.133,-0.081,-0.029,0.026,0.081,0.137,0.195,0.254,0.307,0.368,0.427,0.487,0.552,0.617,0.682,0.744,0.808,0.876,0.944,1.018,1.088,1.165,1.245,1.327,1.41,1.493,1.589,1.684,1.78,1.883,1.994,2.106,2.232,2.353,2.47,2.612,2.754,2.913,3.091,3.307,3.558,3.88,4.256,4.749,5.512,7.017,76.744],21:[-2.599,-2.439,-2.075,-1.891,-1.754,-1.647,-1.559,-1.485,-1.411,-1.347,-1.29,-1.233,-1.179,-1.132,-1.086,-1.04,-0.999,-0.956,-0.916,-0.877,-0.839,-0.806,-0.771,-0.735,-0.698,-0.663,-0.63,-0.598,-0.567,-0.536,-0.506,-0.474,-0.441,-0.41,-0.378,-0.348,-0.318,-0.289,-0.259,-0.23,-0.199,-0.173,-0.143,-0.114,-0.086,-0.057,-0.03,-0.002,0.034,0.041,0.041,0.041,0.041,0.041,0.041,0.041,0.067,0.097,0.124,0.153,0.181,0.212,0.241,0.27,0.299,0.33,0.36,0.39,0.419,0.451,0.481,0.514,0.545,0.576,0.611,0.644,0.676,0.711,0.749,0.784,0.82,0.861,0.903,0.941,0.984,1.028,1.074,1.121,1.173,1.221,1.275,1.341,1.409,1.486,1.574,1.67,1.782,1.927,2.159,2.682,2.682],63:[-46.144,-5.909,-4.375,-3.602,-3.081,-2.745,-2.482,-2.258,-2.075,-1.914,-1.771,-1.646,-1.537,-1.433,-1.337,-1.245,-1.156,-1.076,-1.001,-0.934,-0.869,-0.802,-0.739,-0.678,-0.625,-0.573,-0.521,-0.469,-0.42,-0.375,-0.33,-0.288,-0.247,-0.205,-0.164,-0.123,-0.083,-0.046,-0.01,0.024,0.055,0.087,0.118,0.149,0.18,0.208,0.238,0.266,0.296,0.325,0.352,0.38,0.408,0.436,0.464,0.489,0.515,0.538,0.563,0.587,0.611,0.635,0.658,0.681,0.704,0.717,0.717,0.717,0.723,0.747,0.77,0.795,0.82,0.847,0.873,0.898,0.924,0.95,0.978,1.007,1.038,1.07,1.103,1.136,1.172,1.212,1.252,1.296,1.349,1.404,1.468,1.537,1.612,1.698,1.793,1.901,2.032,2.208,2.503,3.476,5.672]};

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
    vol, dLo: (C[n - 1] / lo - 1) * 100, mom21: (C[n - 1] / C[n - 22] - 1) * 100, mom63: (C[n - 1] / C[n - 64] - 1) * 100 ,ret5: (C[n - 1] / C[n - 6] - 1) * 100};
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
