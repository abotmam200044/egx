/* fc-signals.mjs — قياس كل إشارة فنية على حدة قبل ما تدخل الموديل
   الاستخدام: node tools/fc-signals.mjs
   بيقرا نفس سلسلات fc/ (إغلاقات يومية) ويطلع لكل إشارة ولكل أفق (1/5/21 جلسة)
   عدد المرات اللي اشتغلت فيها، ونسبة نجاحها، والمعدل الأساسي (نسبة الصعود من غير
   أي شرط) — والفرق بينهم. الإشارة اللي فرقها جوه نطاق الضوضاء بتترمي. */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const HS = [1, 5, 21];

function parse(s) {
  const parts = String(s || '').split(',');
  const n = parts.length;
  const C = new Float64Array(n), D = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = parts[i].indexOf(':');
    D[i] = +parts[i].slice(0, k);
    C[i] = +parts[i].slice(k + 1) / 1000;
  }
  return { C, D, n };
}

function sma(C, i, w) {
  if (i - w + 1 < 0) return null;
  let s = 0;
  for (let k = i - w + 1; k <= i; k++) s += C[k];
  return s / w;
}

function rsi(C, i, w = 14) {
  if (i < w) return null;
  let up = 0, dn = 0;
  for (let k = i - w + 1; k <= i; k++) {
    const d = C[k] - C[k - 1];
    if (d > 0) up += d; else dn -= d;
  }
  if (up + dn === 0) return 50;
  return (up / (up + dn)) * 100;
}

function sdOf(C, i, w) {
  if (i - w < 0) return null;
  let s = 0, sq = 0;
  for (let k = i - w + 1; k <= i; k++) { const r = Math.log(C[k] / C[k - 1]); s += r; sq += r * r; }
  const m = s / w;
  return Math.sqrt(Math.max(0, sq / w - m * m));
}

const SIGS = [
  { k: 'trend_up', nm: 'اتجاه صاعد (سعر > 50 > 200)', dir: 'up' },
  { k: 'trend_dn', nm: 'اتجاه هابط (سعر < 50 < 200)', dir: 'dn' },
  { k: 'rsi_up', nm: 'زخم قوي (RSI14 > 55)', dir: 'up' },
  { k: 'rsi_dn', nm: 'زخم ضعيف (RSI14 < 45)', dir: 'dn' },
  { k: 'brk_up', nm: 'اختراق أعلى 20 جلسة', dir: 'up' },
  { k: 'brk_dn', nm: 'كسر أدنى 20 جلسة', dir: 'dn' },
  { k: 'above20', nm: 'فوق متوسط 20 يوم', dir: 'up' },
  { k: 'below20', nm: 'تحت متوسط 20 يوم', dir: 'dn' }
];

const stat = {};
for (const s of SIGS) stat[s.k] = {};
for (const h of HS) stat['_base_' + h] = { n: 0, up: 0 };

const files = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f)).sort();
let used = 0, skipped = 0;

for (const f of files) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { skipped++; continue; }
  if (!d || typeof d.s !== 'string') { skipped++; continue; }
  const { C, n } = parse(d.s);
  if (n < 320) { skipped++; continue; }
  used++;
  for (const h of HS) {
    for (let i = 260; i <= n - 1 - h; i++) {
      const up = C[i + h] > C[i];
      stat['_base_' + h].n++;
      if (up) stat['_base_' + h].up++;
      const s50 = sma(C, i, 50), s200 = sma(C, i, 200), s20 = sma(C, i, 20);
      const r = rsi(C, i);
      let hi = -Infinity, lo = Infinity;
      for (let k = i - 20; k < i; k++) { if (C[k] > hi) hi = C[k]; if (C[k] < lo) lo = C[k]; }
      const fire = {
        trend_up: s50 != null && s200 != null && C[i] > s50 && s50 > s200,
        trend_dn: s50 != null && s200 != null && C[i] < s50 && s50 < s200,
        rsi_up: r != null && r > 55,
        rsi_dn: r != null && r < 45,
        brk_up: C[i] >= hi,
        brk_dn: C[i] <= lo,
        above20: s20 != null && C[i] > s20,
        below20: s20 != null && C[i] < s20
      };
      for (const s of SIGS) {
        if (!fire[s.k]) continue;
        const o = stat[s.k][h] || (stat[s.k][h] = { n: 0, win: 0 });
        o.n++;
        if ((s.dir === 'up' && up) || (s.dir === 'dn' && !up)) o.win++;
      }
    }
  }
}

const pct = (x) => (x * 100).toFixed(1);
console.log('سلسلة: ' + used + ' سهم (' + skipped + ' متخطى)');
for (const h of HS) {
  const b = stat['_base_' + h];
  const base = b.up / b.n;
  console.log('\n=== أفق ' + h + ' جلسة | المعدل الأساسي: ' + pct(base) + '% صعود من ' + b.n + ' حالة');
  for (const s of SIGS) {
    const o = stat[s.k][h];
    if (!o || o.n < 500) { console.log('  ' + s.nm + ': عينة صغيرة (' + (o ? o.n : 0) + ') — مترمية'); continue; }
    const hit = o.win / o.n;
    const se = Math.sqrt((hit * (1 - hit)) / o.n);
    const lift = hit - (s.dir === 'up' ? base : 1 - base);
    const z = se > 0 ? lift / se : 0;
    const side = s.dir === 'up' ? 'صعود' : 'هبوط';
    const verdict = Math.abs(z) < 3 ? 'مترمية (جوه الضوضاء)' : z > 0 ? 'بتضيف' : 'بتضلّل (أسوأ من الأساسي)';
    console.log('  ' + s.nm + ' | ' + pct(hit) + '% ' + side + ' من ' + o.n + ' | الأساسي ' + pct(s.dir === 'up' ? base : 1 - base) + '% | فرق ' + (lift * 100).toFixed(1) + ' نقطة | z=' + z.toFixed(1) + ' | ' + verdict);
  }
}
