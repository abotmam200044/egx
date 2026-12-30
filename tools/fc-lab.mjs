/* ============================================================
   fc-lab.mjs — strict out-of-sample lab for the Scope selection model

   What it does
   - Loads fc/<SYM>.json closes (piastres/1000 -> EGP) and fc/lab/volume.json
     (share volume per session, Yahoo, same source as fc-series.mjs).
   - Cleans corporate actions: the Yahoo series in fc/ are not adjusted for
     splits or bonus issues, so a 2:1 split shows up as a -50% "return".
     Every one-day move beyond the EGX limit (+-45%) is treated as a break and
     the earlier part of that series is back-adjusted (volume adjusted the
     other way, so turnover stays continuous). Use --raw to skip this and see
     the numbers the page is computed on today.
   - Builds one EGX session calendar (union of all stock dates) and aligns
     every stock to it.
   - Computes every feature at session t from closes/volumes up to and
     including t. No full-sample statistics build a score (the three
     production composites keep their published FSTAT constants so the live
     numbers can be reproduced exactly; that is the only place full-sample
     constants appear, and it is flagged in the output).
   - Ranks cross-sectionally at each t, longs the top N equal weight, and
     measures the forward return over H sessions minus the equal-weight
     return of the same eligible universe over the same window.
   - Reports in-sample (first 60% of sessions) and out-of-sample (last 40%),
     at 0% and 0.3% round-trip cost, for 5/21/63 sessions, under four
     universe filters.
   - Two t-stats: Newey-West on daily overlapping windows (lag = H) and the
     plain t on non-overlapping periods (every H-th window). With ~3 years of
     data the second one is the honest one at H=63: it has about four periods.

   Usage
     node tools/fc-lab.mjs                       # cleaned, writes fc/lab/results.json
     node tools/fc-lab.mjs --raw                 # no corporate-action fix
     node tools/fc-lab.mjs --min-hist 260 --exact-target   # fc-track universe
     node tools/fc-lab.mjs --out fc/lab/x.json --quiet
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const FC = path.join(ROOT, 'fc');
const LAB = path.join(FC, 'lab');

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const has = (n) => process.argv.includes('--' + n);
const QUIET = has('quiet');

const CFG = {
  splitFrac: 0.60,
  minHist: Number(arg('min-hist', 252)),
  topN: 10,
  hs: [1, 5, 21, 63],
  cost: 0.003,
  liqMin: 2e6,        /* EGP average daily turnover over 20 sessions */
  priceFloor: 1.0,    /* EGP */
  minBreadth: 40,     /* same floor fc-track uses */
  clean: !has('raw'),
  exactTarget: has('exact-target'),
  listedFrom: Number(arg('listed-from', 0)),
  breakMove: 0.45,    /* |one-day return| beyond any EGX limit = corporate action */
};
const OUT = path.resolve(ROOT, arg('out', 'fc/lab/results.json'));

/* Production constants — copied verbatim from tools/fc-rank.mjs so the
   composites below are the ones actually live on the page. */
const FSTAT = {"rsi":[50.782,18.936],"s20":[1.004,9.46],"s200":[14.434,32.257],"vol":[2.541,2.433],"dLo":[9.388,20.27],"mom21":[3.481,23.334],"mom63":[11.295,41.97]};
const FSPEC = {5:[["rsi",1],["s20",1],["mom21",1]],21:[["rsi",-1]],63:[["mom63",-1],["s200",-1]]};

/* Each feature is tested in one pre-declared direction: +1 = high is
   expected to win, -1 = low is expected to win. */
const FEATURES = [
  { k: 'mom21', dir: 1, label: 'momentum 21' },
  { k: 'mom63', dir: 1, label: 'momentum 63' },
  { k: 'ret5', dir: 1, label: 'return 5' },
  { k: 'rsi14', dir: 1, label: 'RSI14 (high = strong)' },
  { k: 'rsiRev', dir: -1, label: 'RSI14 reversed (oversold)' },
  { k: 's20', dir: 1, label: 'close vs MA20' },
  { k: 's50', dir: 1, label: 'close vs MA50' },
  { k: 's200', dir: 1, label: 'close vs MA200' },
  { k: 'dHi52', dir: 1, label: 'distance from 52w high' },
  { k: 'vol20', dir: -1, label: 'volatility 20 (low wins)' },
  { k: 'turnRatio', dir: 1, label: 'turnover vs 20d average' },
  { k: 'limitUpFollow', dir: 1, label: 'follow-through after a limit-up close' },
  { k: 'secMom21', dir: 1, label: 'sector-relative momentum 21' },
  { k: 'prod5', dir: 1, label: 'PRODUCTION week score' },
  { k: 'prod21', dir: 1, label: 'PRODUCTION month score' },
  { k: 'prod63', dir: 1, label: 'PRODUCTION quarter score' },
];
const FEAT_KEYS = FEATURES.map((f) => f.k).concat(['dHi20']); /* dHi20 feeds the production dLo slot only */

/* ---------- load ---------- */
function loadSectors() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const at = html.indexOf('window.__EGX_DATA__=');
  if (at < 0) return {};
  const start = html.indexOf('{', at);
  let depth = 0, inStr = false, esc = false, j = start;
  for (; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { j++; break; } }
  }
  const data = JSON.parse(html.slice(start, j));
  const map = {};
  for (const s of data.stocks || []) if (s && s.t) map[String(s.t).toUpperCase()] = s.sec || null;
  return map;
}

function loadVolumes() {
  const p = path.join(LAB, 'volume.json');
  if (!fs.existsSync(p)) return null;
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  const out = {};
  for (const sym of Object.keys(raw)) {
    const m = new Map();
    for (const chunk of String(raw[sym].s || '').split(',')) {
      const i = chunk.indexOf(':');
      if (i < 0) continue;
      m.set(+chunk.slice(0, i), +chunk.slice(i + 1));
    }
    out[sym] = m;
  }
  return out;
}

const FILES = fs.readdirSync(FC).filter((f) => /^[A-Z0-9]+\.json$/.test(f));
const sectors = loadSectors();
const volumes = loadVolumes();

const raw = [];
const dateSet = new Set();
const breaks = [];
for (const f of FILES) {
  const sym = f.replace('.json', '');
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(FC, f), 'utf8')); } catch { continue; }
  const parts = String(j.s || '').split(',');
  const D = [], C = [], Craw = [], V = [];
  for (const p of parts) {
    const i = p.indexOf(':');
    if (i < 0) continue;
    const d = +p.slice(0, i), c = +p.slice(i + 1) / 1000;
    if (!(d > 0) || !(c > 0)) continue;
    D.push(d); C.push(c); Craw.push(c);
    const vm = volumes && volumes[sym];
    V.push(vm && vm.has(d) ? vm.get(d) : NaN);
    dateSet.add(d);
  }
  if (D.length < 60) continue;
  if (CFG.listedFrom && D[0] > CFG.listedFrom) continue;   /* السلسلة لازم تبدأ قبل التاريخ ده */

  if (CFG.clean) {
    /* back-adjust every unadjusted split / bonus issue */
    for (let i = C.length - 1; i >= 1; i--) {
      const f2 = C[i] / C[i - 1];
      if (f2 > 1 + CFG.breakMove || f2 < 1 - CFG.breakMove) {
        /* a 2:1 split shows as f2 = 0.5: prices before the break are twice
           what the post-break scale says, so multiply them by f2 (and volume
           by 1/f2, which keeps turnover continuous) */
        for (let x = 0; x < i; x++) { C[x] *= f2; if (V[x] > 0) V[x] /= f2; }
        breaks.push({ sym, date: D[i], move: +(100 * (f2 - 1)).toFixed(1) });
      }
    }
  }
  raw.push({ sym, D, C, Craw, V });
}
raw.sort((a, b) => (a.sym < b.sym ? -1 : 1));

const cal = [...dateSet].sort((a, b) => a - b);
const calIdx = new Map();
cal.forEach((d, i) => calIdx.set(d, i));
const K = cal.length;
const N = raw.length;

/* per symbol, aligned to the calendar */
const S = raw.map((r) => {
  const C = new Float64Array(K).fill(NaN);
  const Craw = new Float64Array(K).fill(NaN);
  const V = new Float64Array(K).fill(NaN);
  const hasS = new Uint8Array(K);
  const hist = new Int32Array(K);
  const ffill = new Float64Array(K).fill(NaN);
  for (let i = 0; i < r.D.length; i++) {
    const k = calIdx.get(r.D[i]);
    if (k == null) continue;
    C[k] = r.C[i]; V[k] = r.V[i]; hasS[k] = 1;
    Craw[k] = r.Craw[i];
  }
  let run = 0, last = NaN;
  for (let k = 0; k < K; k++) {
    if (hasS[k]) { run++; last = C[k]; }
    hist[k] = run;
    ffill[k] = last;
  }
  return { sym: r.sym, sec: sectors[r.sym] || null, C, Craw, V, has: hasS, hist, ffill, own: r };
});

/* ---------- features (own index, trailing only) ---------- */
const FV = {};
for (const k of FEAT_KEYS) FV[k] = S.map(() => new Float32Array(K).fill(NaN));
const setF = (k, s, kk, v) => { if (Number.isFinite(v)) FV[k][s][kk] = v; };

function rsi14(C, i) {
  let g = 0, l = 0;
  for (let x = i - 13; x <= i; x++) { const d = C[x] - C[x - 1]; if (d > 0) g += d; else l -= d; }
  return g + l === 0 ? 50 : 100 * g / (g + l);
}
function meanOf(C, i, p) { let s = 0; for (let x = i - p + 1; x <= i; x++) s += C[x]; return s / p; }
function sd20(C, i) {
  let s = 0, q = 0;
  for (let x = i - 19; x <= i; x++) { const r = Math.log(C[x] / C[x - 1]); s += r; q += r * r; }
  const m = s / 20;
  return Math.sqrt(Math.max(0, q / 20 - m * m));
}

/* average daily turnover (EGP) over 20 sessions, for the liquidity filter */
const TURN20 = S.map(() => new Float64Array(K).fill(NaN));

for (let s = 0; s < N; s++) {
  const A = S[s];
  const { D, C, V } = A.own;
  const n = D.length;
  for (let i = 0; i < n; i++) {
    const k = calIdx.get(D[i]);
    if (k == null) continue;
    const c = C[i];
    if (i >= 5) setF('ret5', s, k, (c / C[i - 5] - 1) * 100);
    if (i >= 21) setF('mom21', s, k, (c / C[i - 21] - 1) * 100);
    if (i >= 63) setF('mom63', s, k, (c / C[i - 63] - 1) * 100);
    if (i >= 14) { const r = rsi14(C, i); setF('rsi14', s, k, r); setF('rsiRev', s, k, r); }
    if (i >= 19) {
      setF('s20', s, k, (c / meanOf(C, i, 20) - 1) * 100);
      setF('vol20', s, k, sd20(C, i) * 100);
      let hi = -Infinity;
      for (let x = i - 19; x <= i; x++) if (C[x] > hi) hi = C[x];
      setF('dHi20', s, k, (c / hi - 1) * 100);
    }
    if (i >= 49) setF('s50', s, k, (c / meanOf(C, i, 50) - 1) * 100);
    if (i >= 199) setF('s200', s, k, (c / meanOf(C, i, 200) - 1) * 100);
    if (i >= 251) {
      let hi = -Infinity;
      for (let x = i - 251; x <= i; x++) if (C[x] > hi) hi = C[x];
      setF('dHi52', s, k, (c / hi - 1) * 100);
    }
    if (i >= 20 && V[i] > 0) {
      let sv = 0, cnt = 0;
      for (let x = i - 19; x <= i; x++) if (V[x] > 0) { sv += V[x] * C[x]; cnt++; }
      if (cnt >= 10 && sv > 0) {
        const avg = sv / cnt;
        TURN20[s][k] = avg;
        setF('turnRatio', s, k, (V[i] * c) / avg);
      }
    }
    if (i >= 2) {
      const r1 = C[i - 1] / C[i - 2] - 1;
      const r0 = C[i] / C[i - 1] - 1;
      setF('limitUpFollow', s, k, r1 >= 0.095 && r0 > 0 ? 1 : 0);
    }
  }
}

/* ---------- cross-sectional pieces ---------- */
const byDateSyms = [];
for (let k = 0; k < K; k++) {
  const list = [];
  for (let s = 0; s < N; s++) if (S[s].has[k]) list.push(s);
  byDateSyms.push(list);
}

/* sector-relative momentum */
const secMed = [];
for (let k = 0; k < K; k++) {
  const g = new Map();
  for (const s of byDateSyms[k]) {
    const v = FV.mom21[s][k];
    if (!Number.isFinite(v)) continue;
    const key = S[s].sec || '_none';
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(v);
  }
  const med = new Map();
  for (const [key, arr] of g) {
    arr.sort((a, b) => a - b);
    med.set(key, arr.length % 2 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2);
  }
  secMed.push(med);
}
for (let s = 0; s < N; s++) {
  for (let k = 0; k < K; k++) {
    const m = FV.mom21[s][k];
    if (!Number.isFinite(m)) continue;
    const med = secMed[k].get(S[s].sec || '_none');
    if (med == null) continue;
    setF('secMom21', s, k, m - med);
  }
}

/* production composites, exactly as fc-rank.mjs builds them */
for (const [name, H] of [['prod5', 5], ['prod21', 21], ['prod63', 63]]) {
  for (let s = 0; s < N; s++) {
    for (let k = 0; k < K; k++) {
      let z = 0, ok = true;
      for (const [key, sg] of FSPEC[H]) {
        const src = key === 'rsi' ? FV.rsi14[s][k]
          : key === 'vol' ? FV.vol20[s][k]
          : key === 'dLo' ? FV.dHi20[s][k]
          : FV[key][s][k];
        if (!Number.isFinite(src)) { ok = false; break; }
        z += sg * (src - FSTAT[key][0]) / FSTAT[key][1];
      }
      if (ok) setF(name, s, k, z);
    }
  }
}

/* ---------- evaluation ---------- */
const splitK = Math.floor(K * CFG.splitFrac);
const splitDate = cal[splitK];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const median = (a) => {
  if (!a.length) return NaN;
  const b = a.slice().sort((x, y) => x - y);
  return b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2;
};

function stats(xs, lag) {
  const n = xs.length;
  if (n < 3) return { n, mean: null, t: null, tNW: null, hit: null };
  const m = mean(xs);
  let g0 = 0;
  for (const x of xs) g0 += (x - m) * (x - m);
  g0 /= n;
  const se = Math.sqrt(g0 / n);
  const L = Math.max(1, Math.min(lag, n - 2));
  let v = g0;
  for (let l = 1; l <= L; l++) {
    let gl = 0;
    for (let i = 0; i + l < n; i++) gl += (xs[i] - m) * (xs[i + l] - m);
    gl /= n;
    v += 2 * (1 - l / (L + 1)) * gl;
  }
  const seNW = Math.sqrt(Math.max(v, 1e-12) / n);
  return {
    n,
    mean: +m.toFixed(3),
    t: +(m / se).toFixed(2),
    tNW: +(m / seNW).toFixed(2),
    hit: +(100 * xs.filter((x) => x > 0).length / n).toFixed(1),
  };
}

const UNIS = [
  { k: 'base', liq: false, price: false, label: 'no filter (252+ sessions of history)' },
  { k: 'liq', liq: true, price: false, label: 'turnover20 >= 2M EGP' },
  { k: 'price', liq: false, price: true, label: 'price >= 1 EGP' },
  { k: 'both', liq: true, price: true, label: 'turnover20 >= 2M EGP and price >= 1 EGP' },
];

function buildRows(H, uni) {
  const rows = [];
  for (let k = CFG.minHist; k + H < K; k++) {
    const arr = [];
    for (const s of byDateSyms[k]) {
      if (S[s].hist[k] < CFG.minHist) continue;
      const c0 = S[s].C[k];
      let c1;
      if (CFG.exactTarget) { c1 = S[s].has[k + H] ? S[s].C[k + H] : NaN; }
      else { c1 = S[s].ffill[k + H]; }
      if (!(c0 > 0) || !(c1 > 0)) continue;
      if (uni.liq && !(TURN20[s][k] >= CFG.liqMin)) continue;
      if (uni.price && !(S[s].Craw[k] >= CFG.priceFloor)) continue;
      arr.push({ s, fwd: c1 / c0 - 1 });
    }
    if (arr.length < CFG.minBreadth) continue;
    const fwds = arr.map((x) => x.fwd);
    const srt = fwds.slice().sort((a, b) => a - b);
    const q = (p) => srt[Math.min(srt.length - 1, Math.max(0, Math.floor(p * (srt.length - 1))))];
    const lo = q(0.01), hi = q(0.99);
    for (const e of arr) e.fwdW = Math.min(hi, Math.max(lo, e.fwd));
    rows.push({ k, arr, univ: mean(fwds), univMed: median(fwds), univW: mean(arr.map((x) => x.fwdW)) });
  }
  return rows;
}

function rankPick(vals, topN) {
  const sorted = vals.slice().sort((a, b) => b.v - a.v);
  return sorted.slice(0, topN).map((x) => x.i);
}

/* scoreAt(k, arr) -> Float64Array of scores aligned to arr */
function runScore(rows, scoreAt, cost, bench, wins) {
  const ex = [];
  for (const r of rows) {
    const sc = scoreAt(r.k, r.arr);
    const vals = [];
    for (let i = 0; i < r.arr.length; i++) if (Number.isFinite(sc[i])) vals.push({ i, v: sc[i] });
    if (vals.length < CFG.minBreadth) continue;
    const picks = rankPick(vals, CFG.topN);
    if (picks.length < 5) continue;
    let sp = 0;
    for (const i of picks) sp += wins ? r.arr[i].fwdW : r.arr[i].fwd;
    const pickRet = sp / picks.length;
    const b = wins ? r.univW : (bench === 'median' ? r.univMed : r.univ);
    ex.push({ k: r.k, x: (pickRet - cost) - b });
  }
  return ex;
}

function splitStats(series, lag) {
  const isAll = series.filter((r) => r.k < splitK).map((r) => r.x * 100);
  const oosAll = series.filter((r) => r.k >= splitK).map((r) => r.x * 100);
  const stride = (a) => a.filter((_, i) => i % Math.max(1, lag) === 0);
  return {
    is: stats(isAll, lag),
    oos: stats(oosAll, lag),
    isPeriods: stats(stride(isAll), lag),
    oosPeriods: stats(stride(oosAll), lag),
  };
}

const result = {
  built: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
  config: { ...CFG, splitDate, sessions: K, symbols: N, first: cal[0], last: cal[K - 1],
    volumeSource: volumes ? 'fc/lab/volume.json (Yahoo daily volume)' : 'MISSING - turnover features skipped',
    corporateActionsFixed: breaks.length,
    note: 'features use closes up to and including t; ranks are cross-sectional at t; production composites keep the published FSTAT constants; is/oos daily series use Newey-West lag=H, isPeriods/oosPeriods are every H-th window' },
  breaks,
  split: { isFrom: cal[CFG.minHist], isTo: cal[splitK - 1], oosFrom: cal[splitK], oosTo: cal[K - 1],
    isSessions: splitK - CFG.minHist, oosSessions: K - splitK },
  universes: {},
  features: {},
  combos: {},
  reproduction: {},
};

const featsOut = {};
for (const f of FEATURES) featsOut[f.k] = { label: f.label, dir: f.dir, byH: {} };

for (const uni of UNIS) {
  result.universes[uni.k] = { label: uni.label, breadth: {}, features: {} };
  for (const H of CFG.hs) {
    const rows = buildRows(H, uni);
    const breadth = rows.map((r) => r.arr.length).sort((a, b) => a - b);
    result.universes[uni.k].breadth[H] = {
      days: rows.length,
      median: breadth.length ? breadth[Math.floor(breadth.length / 2)] : 0,
      min: breadth.length ? breadth[0] : 0,
      max: breadth.length ? breadth[breadth.length - 1] : 0,
    };
    const per = {};
    for (const f of FEATURES) {
      const dir = f.dir, key = f.k;
      const scoreAt = (k, arr) => {
        const out = new Float64Array(arr.length);
        const src = FV[key];
        for (let i = 0; i < arr.length; i++) out[i] = dir * src[arr[i].s][k];
        return out;
      };
      const zero = splitStats(runScore(rows, scoreAt, 0, 'mean'), H);
      const withCost = splitStats(runScore(rows, scoreAt, CFG.cost, 'mean'), H);
      const medBench = splitStats(runScore(rows, scoreAt, 0, 'median'), H);
      const wins = splitStats(runScore(rows, scoreAt, 0, 'mean', true), H);
      per[key] = { zero, cost: withCost, medBench, wins };
      featsOut[key].byH[H] = per[key];
    }
    result.universes[uni.k].features[H] = per;
  }
}
result.features = featsOut;

/* ---------- combined scores ---------- */
function comboScore(keys) {
  return (k, arr) => {
    const out = new Float64Array(arr.length).fill(0);
    let used = 0;
    for (const key of keys) {
      const src = FV[key];
      const vals = [];
      for (let i = 0; i < arr.length; i++) vals.push({ i, v: src[arr[i].s][k] });
      const finite = vals.filter((x) => Number.isFinite(x.v)).sort((a, b) => a.v - b.v);
      if (finite.length < CFG.minBreadth) continue;
      const n = finite.length;
      for (let r = 0; r < n; r++) out[finite[r].i] += (2 * (r + 0.5) / n - 1);
      used++;
    }
    if (!used) return new Float64Array(arr.length).fill(NaN);
    for (let i = 0; i < arr.length; i++) out[i] /= used;
    return out;
  };
}

const baseRows = {};
for (const H of CFG.hs) baseRows[H] = buildRows(H, UNIS[0]);

const SURV = 2.0;
for (const H of CFG.hs) {
  const per = result.universes.base.features[H];
  const ok = (s) => s.tNW != null && s.tNW >= SURV && s.mean > 0;
  const survivorsOOS = FEATURES.filter((f) => ok(per[f.k].zero.oos)).map((f) => f.k);
  const survivorsIS = FEATURES.filter((f) => ok(per[f.k].zero.is)).map((f) => f.k);
  result.combos[H] = { survivorThreshold: SURV, survivorsOOS, survivorsIS };
  if (survivorsOOS.length >= 2) {
    const sc = comboScore(survivorsOOS);
    result.combos[H].survivorCombo = {
      keys: survivorsOOS,
      zero: splitStats(runScore(baseRows[H], sc, 0, 'mean'), H),
      cost: splitStats(runScore(baseRows[H], sc, CFG.cost, 'mean'), H),
    };
  }
  if (survivorsIS.length >= 2) {
    const sc = comboScore(survivorsIS);
    result.combos[H].strictCombo = {
      keys: survivorsIS,
      zero: splitStats(runScore(baseRows[H], sc, 0, 'mean'), H),
      cost: splitStats(runScore(baseRows[H], sc, CFG.cost, 'mean'), H),
    };
  }
}

/* ---------- reproduction of the live numbers ---------- */
function nonOverlapStats(rows, scoreAt, H, phase = 0) {
  const ex = [];
  for (let i = phase; i < rows.length; i += H) {
    const r = rows[i];
    const sc = scoreAt(r.k, r.arr);
    const vals = [];
    for (let j = 0; j < r.arr.length; j++) if (Number.isFinite(sc[j])) vals.push({ i: j, v: sc[j] });
    if (vals.length < CFG.minBreadth) continue;
    const picks = rankPick(vals, CFG.topN);
    let sp = 0;
    for (const j of picks) sp += r.arr[j].fwd;
    ex.push(((sp / picks.length) - r.univ) * 100);
  }
  return stats(ex, H);
}
const track = (() => { try { return JSON.parse(fs.readFileSync(path.join(FC, 'track.json'), 'utf8')); } catch { return null; } })();
for (const H of CFG.hs) {
  /* horizons 1..5 all carry the week composite in production (fc-plans.mjs scoreRow) */
  const key = H <= 5 ? 'prod5' : H === 21 ? 'prod21' : 'prod63';
  const scoreAt = (k, arr) => {
    const out = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i++) out[i] = FV[key][arr[i].s][k];
    return out;
  };
  const mine = nonOverlapStats(baseRows[H], scoreAt, H);
  /* the non-overlapping estimate depends on which session the stride starts
     on; sweep every phase so the spread is visible */
  const phases = [];
  for (let ph = 0; ph < H; ph++) {
    const st = nonOverlapStats(baseRows[H], scoreAt, H, ph);
    phases.push({ phase: ph, mean: st.mean, t: st.t, n: st.n });
  }
  const means = phases.map((x) => x.mean).filter((x) => x != null).sort((a, b) => a - b);
  const live = track && track.hs && track.hs['10'] && track.hs['10'][String(H)];
  result.reproduction[H] = {
    lab: mine,
    phaseSweep: { min: means[0], median: means[Math.floor(means.length / 2)], max: means[means.length - 1], all: phases },
    liveTrack: live ? { periods: live.periods, edge: live.edge, t: live.t, winRate: live.winRate } : null,
  };
}

/* ---------- print ---------- */
if (!QUIET) {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${CFG.clean ? 'CLEANED' : 'RAW'} | sessions ${K} (${cal[0]}..${cal[K - 1]}), symbols ${N}, split ${splitDate} (${result.split.isSessions} IS / ${result.split.oosSessions} OOS sessions), corporate actions fixed ${breaks.length}`);
  for (const uni of UNIS) {
    console.log(`\n=== universe: ${uni.label} ===`);
    for (const H of CFG.hs) {
      const b = result.universes[uni.k].breadth[H];
      console.log(`-- H=${H}: ${b.days} rebalance days, median breadth ${b.median}`);
      console.log('  ' + pad('feature', 30) + pad('IS m', 8) + pad('IS tNW', 7) + pad('OOS m', 9) + pad('OOS tNW', 8) + pad('OOS hit', 8) + pad('OOS n', 7) + pad('periods', 8) + pad('per.t', 7) + 'cost m / tNW');
      const per = result.universes[uni.k].features[H];
      const rowsOut = FEATURES.map((f) => ({ f, s: per[f.k] }))
        .sort((a, b) => (b.s.zero.oos.tNW ?? -99) - (a.s.zero.oos.tNW ?? -99));
      for (const { f, s } of rowsOut) {
        const o = s.zero.oos, i = s.zero.is, c = s.cost.oos, p = s.zero.oosPeriods;
        console.log('  ' + pad(f.k, 30) + pad(i.mean ?? '-', 8) + pad(i.tNW ?? '-', 7) + pad(o.mean ?? '-', 9) + pad(o.tNW ?? '-', 8) + pad(o.hit ?? '-', 8) + pad(o.n ?? '-', 7) + pad(p.n ?? '-', 8) + pad(p.t ?? '-', 7) + `${c.mean ?? '-'} / ${c.tNW ?? '-'}`);
      }
    }
  }
  console.log('\n=== combos (base universe) ===');
  for (const H of CFG.hs) {
    const c = result.combos[H];
    console.log(`H=${H}`);
    for (const kind of ['survivorCombo', 'strictCombo']) {
      const x = c[kind];
      if (!x) { console.log(`  ${kind}: fewer than 2 features qualified`); continue; }
      console.log(`  ${kind} [${x.keys.join(',')}] OOS zero mean ${x.zero.oos.mean} tNW ${x.zero.oos.tNW} hit ${x.zero.oos.hit} n ${x.zero.oos.n} periods ${x.zero.oosPeriods.n} per.t ${x.zero.oosPeriods.t}; cost mean ${x.cost.oos.mean} tNW ${x.cost.oos.tNW}`);
    }
  }
  console.log('\n=== reproduction of fc/track.json (full sample, non-overlapping, no cost) ===');
  for (const H of CFG.hs) {
    const r = result.reproduction[H];
    console.log(`H=${H}: lab edge ${r.lab.mean}% t ${r.lab.t} periods ${r.lab.n} | live edge ${r.liveTrack ? r.liveTrack.edge : '-'}% t ${r.liveTrack ? r.liveTrack.t : '-'} periods ${r.liveTrack ? r.liveTrack.periods : '-'} | phase sweep ${r.phaseSweep.min} .. ${r.phaseSweep.median} .. ${r.phaseSweep.max}`);
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(result));
console.log('\nwrote', OUT, fs.statSync(OUT).size, 'bytes');
