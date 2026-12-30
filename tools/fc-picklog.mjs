/* ============================================================
   fc-picklog.mjs — سجل القوايم اللي نزلت فعلًا

   كل ليلة بعد ما fc-plans.mjs يكتب plans.json، السكربت ده بياخد
   أعلى 15 سهم في كل أفق زي ما الصفحة بتعرضهم بالظبط، وبيثبّتهم
   بتاريخ الجلسة وسعر الإغلاق. السجل ده مش بيتعدل بعد كده: أي قياس
   عليه بعدين هو أداء المنشور، مش أداء محسوب على التاريخ.

   المخرجات: fc/picks-log.jsonl (سطر لكل جلسة، إضافة بس)
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const HZ = [['d', 0], ['w', 4], ['m', 5], ['l', 6]];   /* نفس ترتيب fc-plans: 1,5,21,63 جلسة */
const TOP = 15;

const plans = JSON.parse(fs.readFileSync(path.join(FC, 'plans.json'), 'utf8'));
const minwin = Number(plans.minwin) || 60;

/* فلتر السيولة: نفس اللي الصفحة بتستخدمه، والتداول جاي من الداتا المدمجة في index.html
   (بالمليون جنيه في اليوم). لو مش موجود، بنسجّل من غير فلتر وبنقول كده. */
const MIN_TURN = 2;
let turn = null, sec = null;
try {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const i = html.indexOf('window.__EGX_DATA__=');
  if (i > 0) {
    const start = html.indexOf('{', i);
    const end = html.indexOf('};', start);
    const j = JSON.parse(html.slice(start, end + 1));
    turn = {}; sec = {};
    for (const o of j.stocks || []) {
      const sym = String(o.t).toUpperCase();
      if (Number.isFinite(o.turn)) turn[sym] = o.turn;
      if (o.sec) sec[sym] = o.sec;
    }
  }
} catch (e) { turn = null; }
{
  const pass = turn ? Object.values(turn).filter((v) => Number.isFinite(v) && v >= MIN_TURN).length : 0;
  if (turn && pass < 30) { console.log('turnover looks missing (' + pass + ' symbols pass) - logging unfiltered'); turn = null; }
  else console.log(turn ? 'liquidity filter on (' + pass + ' symbols pass)' : 'no turnover data: logging unfiltered');
}

/* آخر إغلاق لكل سهم من سلسلته */
const last = {};
let session = 0;
for (const f of fs.readdirSync(FC)) {
  if (!/^[A-Z0-9]+\.json$/.test(f)) continue;
  let j; try { j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { continue; }
  const parts = String(j.s || '').split(',');
  if (!parts.length) continue;
  const k = parts[parts.length - 1].indexOf(':');
  const d = Number(parts[parts.length - 1].slice(0, k));
  const c = Number(parts[parts.length - 1].slice(k + 1)) / 1000;
  if (!(d > 0) || !(c > 0)) continue;
  last[f.replace('.json', '')] = { d, p: c };
  if (d > session) session = d;
}

const dirOf = (s) => (s >= 60 ? 'up' : s <= 40 ? 'dn' : 'flat');
const out = { date: session, hs: {} };
const full = {};
for (const [k, ix] of HZ) {
  const rows = [];
  for (const sym of Object.keys(plans.stocks || {})) {
    const r = plans.stocks[sym];
    const cell = r.p && r.p[ix];
    if (!cell || !(cell[2] >= minwin)) continue;
    if (!r.sc || !Number.isFinite(r.sc[ix])) continue;
    const L = last[sym];
    if (!L || L.d !== session) continue;          /* من غير إغلاق الجلسة دي مفيش سعر ندخله */
    if (turn && !(Number.isFinite(turn[sym]) && turn[sym] >= MIN_TURN)) continue;   /* سيولة */
    rows.push({ t: sym, sc: Math.round(r.sc[ix] * 10) / 10, cz: Number.isFinite(r.cz && r.cz[ix]) ? r.cz[ix] : 0, p: L.p, dir: dirOf(r.sc[ix]) });
  }
  rows.sort((a, b) => b.sc - a.sc || b.cz - a.cz);
  full[k] = rows.map(({ t, sc, p, dir }) => ({ t, sc, p, dir }));
  out.hs[k] = full[k].slice(0, TOP);
}

/* السلة اللي الصفحة بتنشرها: واحد لكل قطاع، ٨ كحد أقصى، من قايمة الأسبوع */
{
  const seen = {}, out2 = [];
  for (const it of full.w || []) {
    const k = (sec && sec[it.t]) || '—';
    if (seen[k]) continue;
    seen[k] = 1;
    out2.push(it);
    if (out2.length >= 8) break;
  }
  if (out2.length >= 3) out.hs.b = out2;
}

const logPath = path.join(FC, 'picks-log.jsonl');
const seen = new Set();
if (fs.existsSync(logPath)) {
  for (const line of fs.readFileSync(logPath, 'utf8').split('\n')) {
    const s = line.trim();
    if (!s) continue;
    try { const o = JSON.parse(s); if (o && o.date) seen.add(String(o.date)); } catch {}
  }
}
if (seen.has(String(out.date))) {
  console.log('session', out.date, 'already logged — nothing appended');
  process.exit(0);
}
if (!out.hs.w || !out.hs.w.length) {
  console.error('no week list computed — refusing to log an empty session');
  process.exit(1);
}
fs.appendFileSync(logPath, JSON.stringify(out) + '\n');
console.log('logged session', out.date, 'd/w/m/l =', HZ.map(([k]) => out.hs[k].length).join('/'), 'first w:', out.hs.w.slice(0, 5).map((x) => x.t).join(','));
