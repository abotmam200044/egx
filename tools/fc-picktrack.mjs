/* ============================================================
   fc-picktrack.mjs — أداء القوايم اللي نزلت فعلًا

   بياخد fc/picks-log.jsonl (اللي بيتكتب كل ليلة ومش بيتعدل) وبيقيس
   كل قايمة على الإغلاق الحقيقي بعدها، ويقارنها بالسوق في نفس المدة.
   مفيش اختيار فترة بداية هنا: كل قايمة اتكتبت في يومها.

   المخرجات: fc/picks-track.json
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const H = { d: 1, w: 5, m: 21, l: 63, b: 5 };   /* b = السلة، واحد لكل قطاع */

/* كل السلاسل: تاريخ ← سعر */
const series = {};
for (const f of fs.readdirSync(FC)) {
  if (!/^[A-Z0-9]+\.json$/.test(f)) continue;
  let j; try { j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { continue; }
  const D = [], C = [];
  for (const part of String(j.s || '').split(',')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    D.push(Number(part.slice(0, k)));
    C.push(Number(part.slice(k + 1)) / 1000);
  }
  if (D.length) series[f.replace('.json', '')] = { D, C, at: new Map(D.map((d, i) => [d, i])) };
}

const logPath = path.join(FC, 'picks-log.jsonl');
const lines = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').split('\n').filter((x) => x.trim()) : [];
const rows = [];
for (const line of lines) {
  let e; try { e = JSON.parse(line); } catch { continue; }
  for (const k of Object.keys(H)) {
    const list = (e.hs && e.hs[k]) || [];
    if (!list.length) continue;
    const span = H[k];
    const rets = [], mrets = [];
    for (const it of list) {
      const S = series[it.t];
      if (!S) continue;
      const i = S.at.get(Number(e.date));
      if (i == null || i + span >= S.C.length) continue;
      rets.push((S.C[i + span] / S.C[i] - 1) * 100);
    }
    /* السوق: نفس المدة لكل سهم عنده إغلاقين */
    for (const sym of Object.keys(series)) {
      const S = series[sym];
      const i = S.at.get(Number(e.date));
      if (i == null || i + span >= S.C.length) continue;
      mrets.push((S.C[i + span] / S.C[i] - 1) * 100);
    }
    if (!rets.length || !mrets.length) continue;
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const ret = avg(rets), mkt = avg(mrets);
    rows.push({ date: e.date, h: k, n: rets.length, ret: +ret.toFixed(2), mkt: +mkt.toFixed(2), edge: +(ret - mkt).toFixed(2) });
  }
}
rows.sort((a, b) => a.date - b.date || a.h.localeCompare(b.h));
let firstD = 0;
for (const line of lines) { try { const e = JSON.parse(line); if (e && e.date) { firstD = Number(e.date); break; } } catch {} }
const out = { built: new Date().toISOString().slice(0, 10), from: firstD, sessions: lines.length, rows };
fs.writeFileSync(path.join(FC, 'picks-track.json'), JSON.stringify(out));
console.log('picktrack: sessions logged', lines.length, 'scored rows', rows.length, rows.length ? JSON.stringify(rows[rows.length - 1]) : '');
