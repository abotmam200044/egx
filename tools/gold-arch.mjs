/* ============================================================
   gold-arch.mjs — يحدّث أرشيف الذهب المحمّل في index.html

   الأرشيف في الصفحة (`window.__GOLD_ARCH__`) سلسلة يومية لعيار 21 من
   api.gramaty.app/v1/archive (CC BY 4.0)، محمّلة جوه الصفحة عشان شاشة
   الذهب تشتغل أوفلاين. السكربت ده بيكمّل آخر الأيام بس: بيقرا الشهر
   اللي فيه آخر يوم مسجّل والشهور اللي بعده، بيضيف/بيصحّح أيامها، وسايب
   كل يوم قديم زي ما هو بالحرف.

   وبيحدّث كمان `window.__GOLD_FX__` (سعر الدولار في نفس نافذة الخمس
   سنين، من Yahoo Finance EGP=X) على نفس تاريخي الأرشيف.

   الاستخدام: node tools/gold-arch.mjs
   ============================================================ */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FILE = path.join(ROOT, 'index.html');
const UA = 'Mozilla/5.0 (compatible; scope-egx-refresh)';

const cairoDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(d);

const iso = (yyyymmdd) => yyyymmdd.slice(0, 4) + '-' + yyyymmdd.slice(4, 6) + '-' + yyyymmdd.slice(6, 8);
const compact = (isoDate) => isoDate.replace(/-/g, '');
const epoch = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromEpoch = (ms) => new Date(ms).toISOString().slice(0, 10);

/* يجيب كائن JS المحمّل في الصفحة من غير ما نلمس أي حاجة تانية */
function readBlock(html, name) {
  const at = html.indexOf('window.' + name + '=');
  if (at < 0) throw new Error(name + ' not found');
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
  const text = html.slice(start, j);
  return { start, end: j, text, value: JSON.parse(text) };
}

async function getJSON(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
  }
}

async function monthDays(y, m) {
  const mm = String(m).padStart(2, '0');
  const j = await getJSON('https://api.gramaty.app/v1/archive/' + y + '/' + mm + '.json');
  const out = [];
  for (const d of j.days || []) {
    const p = d && d.prices && d.prices['21'];
    if (d && d.date && p && isFinite(p.close) && p.close > 0) out.push([compact(d.date), String(p.close)]);
  }
  return out;
}

function fxSeries(j) {
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp || !r.indicators || !r.indicators.quote) return [];
  const q = r.indicators.quote[0].close || [];
  const out = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    const c = q[i];
    if (c == null || !isFinite(c) || c <= 0) continue;
    out.push([new Date(r.timestamp[i] * 1000).toISOString().slice(0, 10), Math.round(c * 1000) / 1000]);
  }
  return out;
}

async function main() {
  let html = fs.readFileSync(FILE, 'utf8');
  const arch = readBlock(html, '__GOLD_ARCH__');
  const fx = readBlock(html, '__GOLD_FX__');

  const pairs = arch.value.s.split(',').map((p) => {
    const i = p.indexOf(':');
    return [p.slice(0, i), p.slice(i + 1)];
  });
  const map = new Map(pairs);
  const lastBefore = pairs.length ? iso(pairs[pairs.length - 1][0]) : null;
  if (!lastBefore) throw new Error('archive is empty');

  /* الشهور اللي ممكن يكون فيها جديد: من شهر (آخر يوم - 45 يوم) لحد الشهر الحالي */
  const from = new Date(epoch(lastBefore) - 45 * 86400000);
  const now = new Date(epoch(cairoDate()));
  const months = [];
  let y = from.getUTCFullYear(), m = from.getUTCMonth() + 1;
  while (y < now.getUTCFullYear() || (y === now.getUTCFullYear() && m <= now.getUTCMonth() + 1)) {
    months.push([y, m]);
    m++; if (m > 12) { m = 1; y++; }
  }

  let added = 0, changed = 0, fetched = 0;
  for (const [yy, mm] of months) {
    let days;
    try { days = await monthDays(yy, mm); } catch (e) { console.log('skip ' + yy + '-' + mm + ': ' + e.message); continue; }
    fetched++;
    for (const [d, v] of days) {
      if (!map.has(d)) added++;
      else if (map.get(d) !== v) changed++;
      map.set(d, v);
    }
  }

  const dates = [...map.keys()].sort();
  const s = dates.map((d) => d + ':' + map.get(d)).join(',');
  const first = iso(dates[0]);
  const last = iso(dates[dates.length - 1]);
  const pulled = cairoDate();

  const archOut = { first, last, n: dates.length, src: arch.value.src, pulled, s };
  const archText = JSON.stringify(archOut);

  /* سعر الصرف على نفس نافذة الخمس سنين اللي الصفحة بتحسب عليها */
  let fxText = fx.text;
  try {
    const fxData = fxSeries(await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/EGP=X?range=6y&interval=1d&events=none'));
    const at = (dateStr) => {
      let best = null;
      for (const [d, v] of fxData) { if (d <= dateStr) best = [d, v]; else break; }
      return best;
    };
    const anchorMs = epoch(last) - 1825 * 86400000;
    let d0 = null;
    for (const d of dates) { if (epoch(iso(d)) <= anchorMs) d0 = iso(d); else break; }
    const a0 = d0 && at(d0), a1 = at(last);
    if (a0 && a1) {
      fxText = JSON.stringify({ src: fx.value.src, d0: a0[0], fx0: a0[1], d1: a1[0], fx1: a1[1] });
    }
  } catch (e) {
    console.log('fx not refreshed: ' + e.message);
  }

  const archChanged = archText !== arch.text;
  const fxChanged = fxText !== fx.text;
  if (archChanged) html = html.slice(0, arch.start) + archText + html.slice(arch.end);
  if (fxChanged) {
    const fx2 = readBlock(html, '__GOLD_FX__');
    html = html.slice(0, fx2.start) + fxText + html.slice(fx2.end);
  }
  if (archChanged || fxChanged) fs.writeFileSync(FILE, html);

  console.log('gold: months ' + fetched + ', new days ' + added + ', revised ' + changed +
    ', archive ' + first + ' → ' + last + ' (' + dates.length + ' days)' +
    ', index.html ' + (archChanged || fxChanged ? 'updated' : 'unchanged'));
}

main().catch((e) => { console.error(e); process.exit(1); });
