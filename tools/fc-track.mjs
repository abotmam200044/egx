/* ============================================================
   fc-track.mjs — لو اتبعت الترشيحات، كنت كسبت إيه؟

   بيحاكي الترشيحات على التاريخ: كل يوم بترتيب الأسهم على نفس المزيج
   المقاس (بدون أي معلومة من المستقبل)، بياخد أعلى ١٠، بيمسكهم H جلسة
   بوزن متساوي، ويقارنهم بمتوسط السوق في نفس المدة.

   المخرجات: fc/track.json — فترة بفترة، وشهر بشهر، وملخص.
   مفيش عمولة ولا سبريد ولا سيولة محسوبة — السلسلة إغلاقات بس.
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const OUT = path.join(FC, 'track.json');
const HS = [5, 21, 63];
const NS = [10, 20, 40];
const FILES = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f));

/* نفس أرقام index.html و fc-plans.mjs */
const FSTAT = {"rsi":[50.782,18.936],"s20":[1.004,9.46],"s200":[14.434,32.257],"vol":[2.541,2.433],"dLo":[9.388,20.27],"mom21":[3.498,23.352],"mom63":[11.341,41.996],"ret5":[0.496,6.876]};
const FSPEC = {5:[["rsi",1],["s20",1],["ret5",1]],21:[["rsi",-1]],63:[["mom63",-1],["s200",-1]]};

function load(f) {
  const j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8'));
  const p = String(j.s || '').split(',');
  const n = p.length, D = new Int32Array(n), C = new Float64Array(n);
  for (let i = 0; i < n; i++) { const k = p[i].indexOf(':'); D[i] = +p[i].slice(0, k); C[i] = +p[i].slice(k + 1) / 1000; }
  return { D, C, n, sym: f.replace('.json', '') };
}
const ma = (C, i, p) => { if (i < p - 1) return null; let s = 0; for (let k = i - p + 1; k <= i; k++) s += C[k]; return s / p; };
function rsi(C, i, p = 14) { let g = 0, l = 0; for (let k = i - p + 1; k <= i; k++) { const d = C[k] - C[k - 1]; if (d > 0) g += d; else l -= d; } return g + l === 0 ? 50 : 100 * g / (g + l); }
function sdOf(C, i, p = 20) { let s = 0, q = 0; for (let k = i - p + 1; k <= i; k++) { const r = Math.log(C[k] / C[k - 1]); s += r; q += r * r; } const m = s / p; return Math.sqrt(Math.max(0, q / p - m * m)); }

function feats(C, i) {
  const m20 = ma(C, i, 20), m200 = ma(C, i, 200), v = sdOf(C, i, 20);
  if (m200 == null || v == null) return null;
  let lo = Infinity; for (let k = i - 19; k <= i; k++) if (C[k] < lo) lo = C[k];
  return { rsi: rsi(C, i), s20: (C[i] / m20 - 1) * 100, s200: (C[i] / m200 - 1) * 100,
    vol: v * 100, dLo: (C[i] / lo - 1) * 100, mom21: (C[i] / C[i - 21] - 1) * 100, mom63: (C[i] / C[i - 63] - 1) * 100 ,ret5: (C[i] / C[i - 5] - 1) * 100};
}
function comp(f, H) {
  const sp = FSPEC[H]; if (!sp || !f) return null;
  let z = 0;
  for (const [k, sg] of sp) { const s = FSTAT[k]; if (!Number.isFinite(f[k])) return null; z += sg * (f[k] - s[0]) / s[1]; }
  return z;
}

const data = new Map();
for (const f of FILES) { try { const A = load(f); data.set(A.sym, A); } catch {} }

/* خريطة: تاريخ -> [{sym, i, z}] لكل الأسهم اللي عندها ميزات */
const byDate = new Map();
for (const [sym, A] of data) {
  for (let i = 260; i < A.n; i++) {
    const f = feats(A.C, i); if (!f) continue;
    const zs = {}; let ok = false;
    for (const H of HS) { const z = comp(f, H); zs[H] = z; if (z != null) ok = true; }
    if (!ok) continue;
    const d = A.D[i];
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push({ sym, i, zs });
  }
}
const dates = [...byDate.keys()].sort((a, b) => a - b);

/* خريطة تاريخ -> ترتيب الجلسة في سلسلة السهم، بدل indexOf في كل مرة */
for (const [, A] of data) {
  const m = new Map();
  for (let i = 0; i < A.n; i++) m.set(A.D[i], i);
  A.ix = m;
}

/* كل H جلسات = فترة مستقلة، بداية من الجلسة phase */
function periodsFor(TOPN, H, phase) {
  const periods = [];
  for (let k = phase; k + H < dates.length; k += H) {
    const d0 = dates[k], d1 = dates[k + H];
    const day = byDate.get(d0).filter((r) => r.zs[H] != null);
    if (day.length < 40) continue;
    day.sort((a, b) => b.zs[H] - a.zs[H]);
    const pick = day.slice(0, TOPN);
    let sumP = 0, nP = 0, sumM = 0, nM = 0;
    for (const r of day) {
      const A = data.get(r.sym);
      const j = A.ix.get(d1);
      if (j == null) continue;
      const ret = (A.C[j] / A.C[r.i] - 1) * 100;
      sumM += ret; nM++;
      if (pick.indexOf(r) >= 0) { sumP += ret; nP++; }
    }
    if (nP < 5 || nM < 40) continue;
    periods.push({ d0, d1, ret: +(sumP / nP).toFixed(2), mkt: +(sumM / nM).toFixed(2), n: nP });
  }
  return periods;
}

function statsOf(periods) {
  const ex = periods.map((p) => p.ret - p.mkt);
  const n = ex.length;
  if (!n) return { n: 0, mean: null, se: null, win: null, best: null, worst: null };
  const mean = ex.reduce((a, b) => a + b, 0) / n;
  const se = n > 1 ? Math.sqrt(ex.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n) : null;
  return {
    n, mean, se,
    win: ex.filter((x) => x > 0).length / n * 100,
    best: Math.max.apply(null, ex),
    worst: Math.min.apply(null, ex)
  };
}

const out = {};
for (const TOPN of NS) {
out[TOPN] = {};
for (const H of HS) {
  const periods = periodsFor(TOPN, H, 0);
  const st = statsOf(periods);
  const n = st.n;
  const edge = st.mean;
  const t = st.se ? edge / st.se : null;
  const rets = periods.map((p) => p.ret);
  const mkts = periods.map((p) => p.mkt);

  /* مسح كل أطوار التقسيم: الرقم الواحد بيعتمد على أي جلسة بدأنا العد منها،
     فبنطلع المدى كله ونخلي الصفحة تعرضه بدل رقم واحد محظوظ */
  const phases = [];
  for (let ph = 0; ph < H; ph++) {
    const s2 = statsOf(periodsFor(TOPN, H, ph));
    if (s2.mean == null) continue;
    phases.push({ phase: ph, periods: s2.n, edge: +s2.mean.toFixed(2), t: s2.se ? +(s2.mean / s2.se).toFixed(2) : null });
  }
  const edges = phases.map((x) => x.edge).sort((a, b) => a - b);
  const phase = edges.length ? {
    min: edges[0],
    median: edges.length % 2 ? edges[(edges.length - 1) / 2] : +((edges[edges.length / 2 - 1] + edges[edges.length / 2]) / 2).toFixed(2),
    max: edges[edges.length - 1],
    count: edges.length,
    phases
  } : null;

  out[TOPN][H] = {
    topN: TOPN, periods: n,
    meanRet: n ? +(rets.reduce((a, b) => a + b, 0) / n).toFixed(2) : null,
    meanMkt: n ? +(mkts.reduce((a, b) => a + b, 0) / n).toFixed(2) : null,
    edge: edge != null ? +edge.toFixed(2) : null,
    t: t != null ? +t.toFixed(2) : null,
    winRate: st.win != null ? +st.win.toFixed(1) : null,
    best: st.best != null ? +st.best.toFixed(2) : null,
    worst: st.worst != null ? +st.worst.toFixed(2) : null,
    phase,
    last12: periods.slice(-12).map((p) => ({ d: p.d0, ret: p.ret, mkt: p.mkt }))
  };
  console.error(`top${TOPN} H=${H} periods=${n} top=${out[TOPN][H].meanRet}% mkt=${out[TOPN][H].meanMkt}% edge=${out[TOPN][H].edge}% t=${out[TOPN][H].t} win=${out[TOPN][H].winRate}% phase=${phase ? phase.min + '/' + phase.median + '/' + phase.max : '-'}`);
}
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
fs.writeFileSync(OUT, JSON.stringify({ built: today, method: 'top 10 by the measured composite each period, equal weight, held H sessions, vs equal-weight market; no costs or liquidity filter; edge/t are the stride that starts at the first session, phase.min/median/max is the same measurement over every stride phase', hs: out }));
console.log('wrote', OUT, fs.statSync(OUT).size);
