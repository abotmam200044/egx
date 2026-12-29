/* ============================================================
   fc-series.mjs — يبني fc/<SYM>.json من إغلاقات Yahoo Finance اليومية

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

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

const YEARS = Number(arg('years', '3'));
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
    '?range=' + YEARS + 'y&interval=1d&events=none';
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

  const stats = { at: new Date().toISOString(), years: YEARS, expected: all.length, tried: want.length,
    ok: 0, unchanged: 0, written: 0, failed: [] };
  let cursor = 0;

  async function worker() {
    while (cursor < want.length) {
      const sym = want[cursor++];
      const r = await fetchSeries(sym);
      if (!r.ok) { stats.failed.push(sym + ':' + r.reason); continue; }
      stats.ok++;
      const body = fileFor(sym, r.rows);
      const p = path.join(FC, sym + '.json');
      let old = null;
      try { old = fs.readFileSync(p, 'utf8'); } catch {}
      if (old === body) { stats.unchanged++; continue; }
      fs.writeFileSync(p, body);
      stats.written++;
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, CONC)) }, worker));

  /* السلسلة اللي موجودة فعلاً في fc/ — الرقم اللي الصفحة بتشتغل عليه */
  stats.series = fs.readdirSync(FC).filter((f) => f.endsWith('.json') && f !== 'summary.json' && f !== 'refresh.json').length;
  if (!ONLY.length) fs.writeFileSync(path.join(FC, 'refresh.json'), JSON.stringify(stats));
  console.log('series: ' + stats.series + '/' + stats.expected + ' stocks, wrote ' + stats.written +
    ', unchanged ' + stats.unchanged + ', failed ' + stats.failed.length);
  if (stats.failed.length) console.log('failed: ' + stats.failed.join(' '));
}

main().catch((e) => { console.error(e); process.exit(1); });
