/* ============================================================
   egx-fund.mjs — تحديث بلوك الأساسيات في index.html من سكانر TradingView

   الصفحة بتسحب السعر وكل الأرقام الفنية لايف من سكانر EGX (LIVE_COLS)،
   لكن بلوك الأساسيات — pe, pb, ps, roe, roa, de, dy, beta, mc, والتغيرات
   pw/pm/p3m/p6m/pytd/py — ثابت على تاريخ اللقطة. السكربت ده بيجيب نفس
   البلوك من نفس السكانر اللي livePull بيستخدمه، ويحدّث الحقول دي بس.

   الوحدات متأكد منها قبل أي كتابة (شوف scaleCheck):
     market_cap_basic  → جنيه، بنقسم على 1e9 (اللقطة بالمليار)
     Perf.*            → نسبة مئوية زي ما هي، مش كسر (مفيش ضرب في 100)
     الباقي            → زي ما هو
   أسماء perf_w / perf_1_m الصغيرة بترجع null للسوق المصري، واللي بيرجع
   قيمة فعلًا هو Perf.W / Perf.1M ... إلخ.

   الأمان:
     - بيقرا JSON، بيعدّل، بيعيد تسلسله، وبيحطه بين نفس نقطتي البداية
       والنهاية بالظبط — باقي الملف بايت ببايت زي ما هو.
     - بعد الكتابة بيقرا الملف تاني ويتأكد إن عدد الأسهم والمفاتيح
       التانية ما اتغيروش، وإلا بيرجّع الأصل ويخرج بكود خطأ.
     - افتراضيًا تجربة بس. --write هو اللي بيكتب.
     - أي فشل في الجلب أو رد فاضي = خروج بكود خطأ.

   الاستخدام:
     node tools/egx-fund.mjs            # تجربة وطباعة، مش بيكتب
     node tools/egx-fund.mjs --write    # يكتب index.html
   ============================================================ */

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const HTML = path.join(ROOT, 'index.html');
const KEY = 'window.__EGX_DATA__=';
const SCAN = 'https://scanner.tradingview.com/egypt/scan';
const WRITE = process.argv.includes('--write');

/* عمود TradingView → [اسم الحقل في اللقطة، معامل التحويل، عدد العشريات] */
const FIELDS = [
  ['price_earnings_ttm', 'pe', 1, 2],
  ['price_book_fq', 'pb', 1, 2],
  ['price_sales', 'ps', 1, 2],
  ['return_on_equity', 'roe', 1, 1],
  ['return_on_assets', 'roa', 1, 1],
  ['debt_to_equity', 'de', 1, 2],
  ['dividends_yield_current', 'dy', 1, 2],
  ['beta_1_year', 'beta', 1, 2],
  ['market_cap_basic', 'mc', 1e-9, 2],
  ['Perf.W', 'pw', 1, 2],
  ['Perf.1M', 'pm', 1, 2],
  ['Perf.3M', 'p3m', 1, 2],
  ['Perf.6M', 'p6m', 1, 2],
  ['Perf.YTD', 'pytd', 1, 2],
  ['Perf.Y', 'py', 1, 2]
];
const COLS = ['name', ...FIELDS.map((f) => f[0])];
const PERF = new Set(['pw', 'pm', 'p3m', 'p6m', 'pytd', 'py']);

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const rd = (v, d) => Math.round(v * Math.pow(10, d)) / Math.pow(10, d);
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const die = (msg) => { console.error('✗ ' + msg); process.exit(1); };

/* ---------- أساس البناء: كوميت index.html اللي بنقرا منه ---------- */
function gitInfo() {
  const run = (a) => {
    try { return execFileSync('git', a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; }
    catch (e) { return null; }
  };
  return {
    head: run(['rev-parse', '--short', 'HEAD']),
    full: run(['rev-parse', 'HEAD']),
    subject: run(['log', '-1', '--pretty=%s']),
    remote: run(['rev-parse', '--short', 'origin/main']),
    dirty: run(['-c', 'core.filemode=false', 'status', '--porcelain', '--', 'index.html'])
  };
}
const BASE = gitInfo();
function printBase() {
  if (!BASE.head) { console.log('الأساس: مش نسخة git — مفيش كوميت يتسجل.'); return; }
  console.log(`الأساس: ${BASE.head} · ${BASE.subject || ''}`);
  if (BASE.dirty) console.log('  ⚠ index.html فيه تعديلات مش متكومتة — الأساس مش حالة كوميت.');
  if (BASE.remote && BASE.head !== BASE.remote) console.log(`  ⚠ الأساس مش origin/main (الريموت عند ${BASE.remote}) — نزّل نسخة جديدة قبل البناء وإلا هترجّع شغل تاني لورا.`);
}

/* ---------- 1. الجلب: نفس جسم وترويسات livePull ---------- */
async function scan() {
  const body = JSON.stringify({
    filter: [{ left: 'type', operation: 'in_range', right: ['stock', 'dr', 'fund'] }],
    options: { lang: 'en' }, markets: ['egypt'], columns: COLS,
    sort: { sortBy: 'name', sortOrder: 'asc' }, range: [0, 500]
  });
  let res;
  try {
    res = await fetch(SCAN, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) {
    die('فشل الجلب من السكانر: ' + ((e && e.message) || e));
  }
  if (!res.ok) die('السكانر رد ' + res.status);
  let j;
  try { j = await res.json(); } catch (e) { die('رد السكانر مش JSON'); }
  if (!j || !Array.isArray(j.data) || !j.data.length) die('رد السكانر فاضي');
  return j;
}

/* ---------- 2. قراءة اللقطة من index.html ---------- */
const html0 = fs.readFileSync(HTML, 'utf8');
if (html0.indexOf(KEY) !== html0.lastIndexOf(KEY)) die('مفتاح __EGX_DATA__ ظاهر أكتر من مرة');
const iKey = html0.indexOf(KEY);
if (iKey < 0) die('مفيش __EGX_DATA__ في index.html');
const start = iKey + KEY.length;
const end = html0.indexOf('\n', start);
if (end < 0) die('مش لاقي آخر سطر البيانات');
const spanOld = html0.slice(start, end);            /* JSON + ';' */
const jsonOld = spanOld.replace(/;$/, '');
if (jsonOld === spanOld) die('سطر البيانات مش منتهي بـ ;');
const prefix = html0.slice(0, start);
const suffix = html0.slice(end);
const data = JSON.parse(jsonOld);
const stocks = data.stocks;
if (!Array.isArray(stocks) || !stocks.length) die('اللقطة مفيهاش أسهم');
const keysOld = Object.keys(data);
const nStocks = stocks.length;
/* نسخة من القيم القديمة للطباعة قبل أي تعديل */
const before = new Map(stocks.map((o) => [o.t, FIELDS.map(([, f]) => o[f])]));
/* بصمة الأصل قبل أي تعديل. الحرس بيقارن بيها، مش بالكائن بعد ما اتعدّل:
   مقارنة المكتوب بالكائن المعدّل بتثبت إن الكتابة رجعت زي ما هي، بس مش
   بتكشف تعديل حصل في حقل مش مستهدف. */
const origTop = new Map(keysOld.map((k) => [k, JSON.stringify(data[k])]));
const stocksOrigArr = JSON.parse(JSON.stringify(stocks));

/* ---------- 3. المطابقة والتحديث ---------- */
const rows = (await scan()).data;
const byTicker = new Map();
for (const r of rows) byTicker.set(String(r.s).split(':')[1], r.d);

const matched = [];
const unmatched = [];
for (const o of stocks) { if (byTicker.has(o.t)) matched.push(o); else unmatched.push(o.t); }

/* فحص الوحدة: نقارن مقادير اللقطة بمقادير السكانر بعد التحويل.
   لو المعامل غلط (×100 أو ÷1e9 في الاتجاه الغلط) النسبة تطلع بعيدة جدًا. */
const scaleRows = [];
const scaleBad = [];
for (const [col, f, k] of FIELDS) {
  const ratios = [];
  let pairs = 0;
  for (const o of matched) {
    const d = byTicker.get(o.t);
    const raw = d[COLS.indexOf(col)];
    const sv = o[f];
    if (!num(raw) || !num(sv)) continue;
    pairs++;
    const cv = raw * k;
    if (Math.abs(sv) > 0.01 && Math.abs(cv) > 0.01) ratios.push(sv / cv);
  }
  const r = med(ratios);
  const ok = !Number.isFinite(r) || (r >= 0.4 && r <= 2.5);
  scaleRows.push([f, col, pairs, r, ok]);
  if (!ok) scaleBad.push(`${f}: median(snapshot/tv)=${r.toFixed(3)}`);
}
if (scaleBad.length) {
  console.error('✗ الوحدة مش متطابقة — مش هكتب حاجة:');
  for (const s of scaleBad) console.error('  ' + s);
  process.exit(1);
}

const changes = [];       /* {t, f, from, to} */
const perField = {};
const skippedNull = {};
for (const [, f] of FIELDS) { perField[f] = 0; skippedNull[f] = 0; }

for (const o of matched) {
  const d = byTicker.get(o.t);
  for (const [col, f, k, dec] of FIELDS) {
    const raw = d[COLS.indexOf(col)];
    if (!num(raw)) { skippedNull[f]++; continue; }
    const next = rd(raw * k, dec);
    const prev = o[f];
    /* التغيرات: صفر معناها "مفيش تاريخ" لما اللقطة أصلًا null — منخترعش 0% */
    if (PERF.has(f) && next === 0 && (prev === null || prev === undefined)) { skippedNull[f]++; continue; }
    if (num(prev) && Math.abs(prev - next) < 1e-9) continue;
    if (prev === next) continue;
    changes.push({ t: o.t, f, from: prev, to: next });
    perField[f]++;
    o[f] = next;
  }
}

/* ---------- 3b. graham و mos ----------
   الاتنين بيتحسبوا من pe و pb، فلازم يتحركوا معاهم وإلا هيبقى فيه تناقض
   جوه نفس السهم. المعادلة اتأكدت من اللقطة نفسها: p * sqrt(22.5/(pe*pb)). */
const changedGm = [];
for (const o of matched) {
  if (!num(o.pe) || !num(o.pb) || !num(o.p) || o.pe <= 0 || o.pb <= 0) continue;
  const g = o.p * Math.sqrt(22.5 / (o.pe * o.pb));
  const gr = rd(g, 2);
  const mo = g > 0 ? rd((g - o.p) / g * 100, 1) : null;
  const sameG = num(o.graham) && Math.abs(o.graham - gr) < 1e-9;
  const sameM = num(o.mos) && num(mo) && Math.abs(o.mos - mo) < 1e-9;
  if (sameG && sameM) continue;
  o.graham = gr; o.mos = mo; changedGm.push(o.t);
}
/* تاريخ البناء بيتحرك مع التحديث — الهيدر بيقراه */
const nowC = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
data.built = nowC.replace(',', '');
data.builtUTC = new Date().toISOString();

const touched = new Set(changes.map((c) => c.t)).size;

/* ---------- 4. الطباعة ---------- */
const fv = (v) => (v === null || v === undefined ? '—' : String(v));
console.log('== egx-fund — أساسيات من سكانر TradingView ==');
printBase();
console.log(`صفوف السكانر: ${rows.length} · أسهم اللقطة: ${nStocks} · اتطابقوا: ${matched.length}` +
  (unmatched.length ? ` · مش موجودين في السكانر: ${unmatched.length} (${unmatched.slice(0, 8).join(', ')}${unmatched.length > 8 ? '…' : ''})` : ''));
console.log('\nفحص الوحدة (وسيط |اللقطة| ÷ |السكانر بعد التحويل| — لازم يقرب من 1):');
for (const [f, col, pairs, r, ok] of scaleRows) {
  console.log(`  ${f.padEnd(5)} ${col.padEnd(24)} n=${String(pairs).padStart(3)}  نسبة=${Number.isFinite(r) ? r.toFixed(3) : '—  '}  ${ok ? 'ok' : '✗'}`);
}

/* جدول جنب بعض: 8 أسهم من أحجام مختلفة */
const sized = matched.slice().sort((a, b) => (num(b.mc) ? b.mc : -1) - (num(a.mc) ? a.mc : -1));
const picks = [];
const idx = [0, 20, 50, 100, 150, 200, 250, sized.length - 1];
for (const i of idx) if (sized[i] && !picks.includes(sized[i])) picks.push(sized[i]);
console.log('\nجنب بعض — اللقطة فوق والجديد تحتها:');
for (const o of picks) {
  const old = before.get(o.t);
  const head = ('  ' + o.t).padEnd(12);
  console.log(head + 'اللقطة ' + FIELDS.map(([, f], i) => `${f} ${fv(old[i])}`).join(' | '));
  console.log(' '.repeat(11) + 'الجديد ' + FIELDS.map(([, f]) => `${f} ${fv(o[f])}`).join(' | '));
}

console.log(`\nالحقول اللي اتحركت: ${changes.length} حقل في ${touched} سهم`);
console.log('  ' + FIELDS.map(([, f]) => `${f} ${perField[f]}`).join(' · '));
const nulls = FIELDS.filter(([, f]) => skippedNull[f]).map(([, f]) => `${f} ${skippedNull[f]}`);
if (nulls.length) console.log('  من غير قيمة من السكانر (اتساب زي ما هو): ' + nulls.join(' · '));

const examples = changes.slice(0, 3);
if (examples.length) {
  console.log('\n٣ أمثلة قبل/بعد:');
  const byStock = new Map();
  for (const c of changes) { if (!byStock.has(c.t)) byStock.set(c.t, []); byStock.get(c.t).push(c); }
  let k = 0;
  for (const [t, list] of byStock) {
    console.log(`  ${t}: ` + list.slice(0, 5).map((c) => `${c.f} ${fv(c.from)}→${fv(c.to)}`).join(' | '));
    if (++k >= 3) break;
  }
}

/* ---------- 5. الكتابة ---------- */
if (!changes.length && !changedGm.length) { console.log('\nمفيش أي تغيير — الملف زي ما هو.'); process.exit(0); }
if (!WRITE) { console.log('\nتجربة بس — مفيش كتابة. استخدم --write عشان تكتب.'); process.exit(0); }

const spanNew = JSON.stringify(data) + ';';
const out = prefix + spanNew + suffix;
const sizeBefore = Buffer.byteLength(html0, 'utf8');
const sizeAfter = Buffer.byteLength(out, 'utf8');
fs.writeFileSync(HTML, out);

/* ---------- 6. التحقق بعد الكتابة ---------- */
function fail(msg) {
  fs.writeFileSync(HTML, html0);
  console.error('✗ ' + msg + ' — رجّعت الملف زي ما كان.');
  process.exit(1);
}
const html1 = fs.readFileSync(HTML, 'utf8');
if (!html1.startsWith(prefix) || !html1.endsWith(suffix)) fail('حاجة برّه بلوك البيانات اتغيرت');
const spanBack = html1.slice(start, start + spanNew.length);
if (spanBack !== spanNew) fail('بلوك البيانات مش زي ما اتكتب');
let data2;
try { data2 = JSON.parse(spanBack.replace(/;$/, '')); } catch (e) { fail('الملف الجديد مش JSON صالح'); }
const keysNew = Object.keys(data2);
if (keysNew.join(',') !== keysOld.join(',')) fail('مفاتيح المستوى الأعلى اتغيرت');
if (data2.stocks.length !== nStocks) fail('عدد الأسهم اتغير');
for (const k of keysOld) {
  if (k === 'stocks' || k === 'built' || k === 'builtUTC') continue;
  if (JSON.stringify(data2[k]) !== origTop.get(k)) fail('القيمة ' + k + ' اتغيرت');
}
const CHANGED = new Set([...FIELDS.map(([, f]) => f), 'graham', 'mos']);
for (let i = 0; i < nStocks; i++) {
  const a = data.stocks[i], b = data2.stocks[i], o = stocksOrigArr[i];
  if (a.t !== b.t || o.t !== b.t) fail('ترتيب الأسهم اتغير عند ' + a.t);
  for (const k of Object.keys(a)) {
    if (CHANGED.has(k)) continue;
    if (JSON.stringify(o[k]) !== JSON.stringify(b[k])) fail('حقل مش مستهدف اتغير: ' + a.t + '.' + k);
  }
  for (const k of CHANGED) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) fail('قيمة مش زي ما خططنا: ' + a.t + '.' + k);
}
for (const k of keysNew) if (!keysOld.includes(k)) fail('مفتاح جديد ظهر: ' + k);

console.log(`\n✓ اتكتب index.html — ${changes.length} حقل في ${touched} سهم`);
console.log(`  الحجم: ${sizeBefore} → ${sizeAfter} بايت (${sizeAfter - sizeBefore >= 0 ? '+' : ''}${sizeAfter - sizeBefore}) · الأساس ${BASE.head || '—'}`);
console.log('  إعادة القراءة: عدد الأسهم والمفاتيح التانية زي ما هي، وباقي الملف بايت ببايت.');
