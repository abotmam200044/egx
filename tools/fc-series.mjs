/* ============================================================
   fc-series.mjs — يبني fc/<SYM>.json من إغلاقات Yahoo Finance اليومية

   ضبط العمليات على رأس المال: إغلاقات Yahoo هنا مش معدّلة لتجزئة السهم
   ولا لمنح الأسهم، فالتجزئة ٢:١ بتظهر كأنها هبوط ٥٠٪ في جلسة واحدة
   (ولقينا ٣٩ حالة كده في ٣٥ سهم، منها AIFI يوم 20240822 بزيادة ٦٣٢٪).
   كل حركة في جلسة واحدة بره حدود البورصة (±٤٥٪) بتتعامل كعملية على
   رأس المال: الأسعار اللي قبلها بتتضرب في النسبة عشان الحركة تختفي،
   وكل عملية بتتسجل في fc/adjust.json مع النسبة والتاريخ. الإغلاق الأخير
   ما بيتغيرش، فالسعر اللي الصفحة بتعرضه من السكانر يفضل زي ما هو.

   ليه Yahoo: سكانر البورصة (scanner.tradingview.com/egypt/scan) بيرجّع
   لقطة حقول للجلسة وبس، ومفيش عنده سلسلة إغلاقات يومية ولا endpoint تاريخ
   على نفس الهوست. فالسلسلة بتتبني من Yahoo (رمز EGX على Yahoo = <SYM>.CA)
   والسعر المعروض في الصفحة يفضل من السكانر.

   الاستخدام:
     node tools/fc-series.mjs                 # كل الأسهم، 3 سنين
     node tools/fc-series.mjs --only COMI,HRHO
     node tools/fc-series.mjs --years 5
     node tools/fc-series.mjs --concurrency 4

   بيكتب ملف السهم بس لو محتواه اتغير، فإعادة التشغيل من غير جلسة جديدة
   مش بتعمل أي تغيير. وبيخرج بكود 0 حتى لو بعض الرموز فشلت (الرمز اللي
   مش موجود عند Yahoo بيفضل «مش معروف» في الصفحة)، والتقرير في
   fc/refresh.json.
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const UA = 'Mozilla/5.0 (compatible; scope-egx-refresh)';
const BRK = 0.45;          /* أي حركة يومية أكبر من كده مستحيلة في البورصة = عملية على رأس المال */
const ADJ = path.join(FC, 'adjust.json');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

const YEARS = Number(arg('years', '3'));
/* --from YYYY-MM-DD بياخد أطول سلسلة عند Yahoo من التاريخ ده (period1/period2)
   بدل range=Ny، وبيسيب كل سهم باللي عنده فعلاً */
const FROM = arg('from', '2015-01-01');   /* الافتراضي أطول سلسلة عند Yahoo: القياس كله مبني على ١٢ سنة، وسكوت الفلاج مرة رجّع البيانات لـ٣ سنين */
const P1 = FROM ? Math.floor(Date.parse(FROM + 'T00:00:00Z') / 1000) : null;
const P2 = Math.floor(Date.now() / 1000) + 86400;
const CONC = Number(arg('concurrency', '6'));
const ONLY = arg('only', '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);

/* قايمة الأسهم من index.html نفسها — مصدر واحد للرموز */
function tickers() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const at = html.indexOf('window.__EGX_DATA__=');
  if (at < 0) throw new Error('window.__EGX_DATA__ not found in index.html');
  const start = html.indexOf('{', at);
  let depth = 0, inStr = false, esc = false, j = start;
  for (; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { j++; break; } }
  }
  const data = JSON.parse(html.slice(start, j));
  const list = (data.stocks || []).map((s) => s.t).filter(Boolean);
  if (!list.length) throw new Error('no stocks in __EGX_DATA__');
  return list;
}

const ymd = (ts) => {
  const d = new Date(ts * 1000);
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year + p.month + p.day;
};

async function fetchSeries(sym) {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym + '.CA') +
    (P1 ? '?period1=' + P1 + '&period2=' + P2 : '?range=' + YEARS + 'y') + '&interval=1d&events=none';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (res.status === 404) return { sym, ok: false, reason: '404' };
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      const r = j && j.chart && j.chart.result && j.chart.result[0];
      if (!r || !r.timestamp || !r.indicators || !r.indicators.quote || !r.indicators.quote[0]) {
        return { sym, ok: false, reason: 'no-data' };
      }
      const ts = r.timestamp;
      const cl = r.indicators.quote[0].close || [];
      const rows = [];
      for (let i = 0; i < ts.length; i++) {
        const c = cl[i];
        if (c == null || !isFinite(c) || c <= 0) continue;
        rows.push(ymd(ts[i]) + ':' + Math.round(c * 1000));
      }
      if (rows.length < 2) return { sym, ok: false, reason: 'thin' };
      return { sym, ok: true, rows };
    } catch (e) {
      if (attempt === 3) return { sym, ok: false, reason: String(e.message || e) };
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

/* بيرجع الصفوف معدّلة، وبيضيف كل عملية على رأس المال لقايمة السجل */
function adjustRows(sym, rows, actions) {
  const D = [], P = [];
  for (const r of rows) { const i = r.indexOf(':'); D.push(+r.slice(0, i)); P.push(+r.slice(i + 1)); }
  const found = [];
  for (let i = 1; i < P.length; i++) {
    const f = P[i] / P[i - 1];
    if (f > 1 + BRK || f < 1 - BRK) found.push({ i, f, from: P[i - 1], to: P[i] });
  }
  if (!found.length) return rows;
  /* من الآخر للأول: كل عملية بتضرب اللي قبلها في نسبتها، والنسبة نفسها
     ما بتتغيرش لما اللي قبلها يتضرب، فالترتيب ما بيفرقش */
  for (let k = found.length - 1; k >= 0; k--) {
    const { i, f } = found[k];
    for (let x = 0; x < i; x++) P[x] = Math.round(P[x] * f);
  }
  for (const { i, f, from, to } of found) {
    actions.push({
      sym, date: D[i],
      ratio: +f.toFixed(6),
      shares: +(1 / f).toFixed(4),
      kind: f < 1 ? 'split' : 'consolidation',
      from: +(from / 1000).toFixed(3),
      to: +(to / 1000).toFixed(3)
    });
  }
  const out = [];
  for (let i = 0; i < D.length; i++) out.push(D[i] + ':' + P[i]);
  return out;
}

function fileFor(sym, rows) {
  const first = rows[0].slice(0, 8);
  const last = rows[rows.length - 1].slice(0, 8);
  return JSON.stringify({
    t: sym,
    y: sym + '.CA',
    src: 'Yahoo Finance',
    from: Number(first),
    to: Number(last),
    n: rows.length,
    s: rows.join(',')
  });
}

async function main() {
  fs.mkdirSync(FC, { recursive: true });
  const all = tickers();
  const want = ONLY.length ? all.filter((t) => ONLY.includes(t)) : all;

  const stats = { at: new Date().toISOString(), years: YEARS, from: FROM || null, expected: all.length, tried: want.length,
    ok: 0, unchanged: 0, written: 0, failed: [] };
  const actions = [];
  let cursor = 0;

  async function worker() {
    while (cursor < want.length) {
      const sym = want[cursor++];
      const r = await fetchSeries(sym);
      if (!r.ok) { stats.failed.push(sym + ':' + r.reason); continue; }
      stats.ok++;
      const rows = adjustRows(sym, r.rows, actions);
      const body = fileFor(sym, rows);
      const p = path.join(FC, sym + '.json');
      let old = null;
      try { old = fs.readFileSync(p, 'utf8'); } catch {}
      if (old === body) { stats.unchanged++; continue; }
      fs.writeFileSync(p, body);
      stats.written++;
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, CONC)) }, worker));

  /* سجل العمليات على رأس المال: من الإغلاقات بس مبنقدرش نفرّق بين تجزئة
     ومنحة أسهم، فالنوع هنا اتجاه الحركة مش سببها */
  if (!ONLY.length) {
    const list = actions.slice().sort((a, b) => a.date - b.date || (a.sym < b.sym ? -1 : 1));
    const bySym = {};
    for (const a of list) bySym[a.sym] = (bySym[a.sym] || 0) + 1;
    const doc = {
      built: stats.at.slice(0, 10),
      method: 'one-day move beyond the EGX price limit (+-45%) treated as a corporate action; closes before it multiplied by the ratio so the move disappears; closes only, so split vs bonus issue cannot be separated',
      threshold: BRK,
      count: list.length,
      symbols: Object.keys(bySym).length,
      actions: list
    };
    fs.writeFileSync(ADJ, JSON.stringify(doc));
    console.log('adjust: ' + list.length + ' corporate actions in ' + Object.keys(bySym).length + ' symbols');
  }

  /* السلسلة اللي موجودة فعلاً في fc/ — الرقم اللي الصفحة بتشتغل عليه */
  stats.series = fs.readdirSync(FC).filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'refresh.json').length;
  if (!ONLY.length) fs.writeFileSync(path.join(FC, 'refresh.json'), JSON.stringify(stats));
  console.log('series: ' + stats.series + '/' + stats.expected + ' stocks, wrote ' + stats.written +
    ', unchanged ' + stats.unchanged + ', failed ' + stats.failed.length);
  if (stats.failed.length) console.log('failed: ' + stats.failed.join(' '));
}

main().catch((e) => { console.error(e); process.exit(1); });
