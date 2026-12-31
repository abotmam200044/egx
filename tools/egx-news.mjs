/* ============================================================
   egx-news.mjs — تحديث بلوك الأخبار في index.html من مصدرين

   بلوك news في اللقطة ثابت على 28 ديسمبر ومفيش باني ليه في الريبو.
   السكربت ده بيجيب أخبار كل كود من مصدرين ويدمجهم في نفس البلوك:

   1) news-mediator بتاع TradingView (إنجليزي) — أخبار الوكالات مربوطة
      بالكود مباشرة: Reuters, Quartr, London Stock Exchange.
   2) Google News RSS — استعلام عربي باسم الشركة العربي + «البورصة»،
      واستعلام إنجليزي بالاسم الإنجليزي + «Egypt». ده المصدر اللي جابت
      منه اللقطة أخبار 28 ديسمبر، وهو الأسرع في السوق المصري.

   شكل الخبر زي ما هو في اللقطة بالظبط: {d, t, s, u, k} و g:1 لو جاي من
   Google News (الصفحة بتقرا g وتكتب «تجميع» بدل «مرتبط بالسهم»).
     d  تاريخ النشر بتوقيت القاهرة YYYY-MM-DD
     t  العنوان زي ما المصدر بعتته (بنشيل لاحقة « - اسم المصدر» بتاعة Google)
     s  اسم المصدر
     u  الرابط الكامل
     k  التصنيف من العنوان (إنجليزي أو عربي)

   فلتر الضوضاء (Google بس، لأن البحث نص حر):
   الخبر بيتقبل بس لو عنوانه فيه كلمة مميزة من اسم الشركة نفسها: 4 حروف
   على الأقل، بعد شيل التشكيل وتوحيد الألف والياء والتاء المربوطة، ومع
   استبعاد الكلمات العامة (البورصة/مصر/ش.م.م/شركة/مجموعة/القابضة/مؤشر/
   السوق/أسهم/تداول + Egypt/Group/Holding/Company... إلخ). أي خبر مش
   فيه كلمة زي دي بيتشال، وعدد اللي اتشال بيتطبع لكل استعلام.
   وفوق كده بتتشال عناوين لفّة السوق (إيجي إكس 30/70/100، مؤشر البورصة،
   ختام/مستهل التعاملات، الأسهم النشطة، إغلاق مرتفع/منخفض، أداء البورصة،
   EGX closes، bourse، stocks to watch ...): دي خبر سوق مش خبر شركة حتى
   لو اسم الشركة جوّاها. نفس القائمة بتتشال بيها أخبار Google المتخزنة
   وقت التحديث، وإلا اللفّة القديمة تفضل في البلوك للأبد.

   سياسة الدمج (مهمة):
   المصدر الإنجليزي أحدث خبر عنده لمعظم الأكواد أقدم من اللقطة، فلو
   استبدلنا على طول «أحدث خبر» بيرجع لورا والصفحة بتقلب تحذير «قديم».
   فالافتراضي: توحيد بين اللي موجود والجديد، شيل المكرر (id أو عنوان
   مطبّع)، ترتيب بالأحدث، وأول 6. البلوك ما بيرجعش لورا أبدًا.
   --replace بيستبدل بالجديد بس.

   الأمان (نفس نمط egx-fund.mjs):
     - قراءة JSON، تعديل، إعادة تسلسل، ولصق بين نفس نقطتي البداية
       والنهاية — باقي الملف بايت ببايت زي ما هو.
     - بعد الكتابة: مقارنة كل حاجة بأصل اتاخد قبل أي تعديل (مش بالكائن
       بعد ما اتعدّل)، وكل سهم زي ما هو، وكل كود مالوش تغيير زي ما هو،
       وشكل البلوك سليم. أي اختلاف = رجوع للأصل وخروج بكود خطأ.
     - stocks و built و builtUTC مش بيتلمسوا. البلوك الوحيد اللي بيتكتب news.
     - افتراضيًا تجربة بس. --write هو اللي بيكتب.
     - فشل مصدر لكود واحد مش بيفشّل الراند. فشل كل المصادر لكل الأكواد =
       خروج بكود خطأ.

   الاستخدام:
     node tools/egx-news.mjs              # تجربة وطباعة
     node tools/egx-news.mjs --write      # يكتب index.html
     node tools/egx-news.mjs --replace    # استبدال بدل دمج (مع --write)
   ============================================================ */

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const HTML = path.join(ROOT, 'index.html');
const KEY = 'window.__EGX_DATA__=';
const TV = 'https://news-mediator.tradingview.com/news-flow/v2/news';
const G = 'https://news.google.com/rss/search';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const WRITE = process.argv.includes('--write');
const REPLACE = process.argv.includes('--replace');
const MAX = 6;          /* أقصى عدد أخبار للسهم */
const CONC = 6;         /* أكواد في نفس الوقت */
const TIMEOUT = 8000;   /* مهلة الطلب الواحد */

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

/* ---------- 1. المصنّف: إنجليزي (regex) وعربي (جذور) ---------- */
const K_RULES = [
  ['results', /\b(profits?|loss(es)?|net income|earnings?|results?|revenues?)\b/i,
    ['ارباح', 'نتائج', 'صافي', 'خسار', 'ايرادات']],
  ['dividend', /\b(dividends?|distributions?|payouts?)\b/i,
    ['توزيع', 'كوبون']],
  ['capital', /\b(capital increase|rights issue|capital raise|capital raising|increase.{0,15}capital)\b/i,
    ['زياده راس', 'مضاعفه راس', 'راسمال', 'اكتتاب']],
  ['contract', /\b(contracts?|agreements?|signs|signed|deals?|awards?|awarded)\b/i,
    ['عقد', 'عقود', 'اتفاقيه', 'توقيع']],
  ['expansion', /\b(expansion|expands?|launch(es|ed)?|new plant|opens?|opened|inaugurates?)\b/i,
    ['توسع', 'افتتاح', 'مصنع جديد']],
  ['regulatory', /\b(regulators?|regulatory|fra|approvals?|approves?|licen[cs]es?|compliance)\b/i,
    ['الرقابه الماليه', 'هيئه', 'ترخيص', 'موافقه']],
  ['board', /\b(board|appoints?|appointed|chairman|ceo|resigns?|resigned|resignation)\b/i,
    ['مجلس الاداره', 'تعيين', 'استقاله']],
  ['ownership', /\b(stakes?|acquisitions?|acquires?|acquired|mergers?|merges?|ownership)\b/i,
    ['حصت', 'حصص', 'استحواذ', 'اندماج']],
  ['guidance', /\b(guidance|forecasts?|outlook|expects?|expected)\b/i,
    ['توقعات', 'مستهدفات']]
];
const CATS = ['results', 'dividend', 'capital', 'contract', 'expansion', 'regulatory', 'board', 'ownership', 'guidance', 'other'];

/* تطبيع عربي: تشكيل وتطويل، ألف/ياء/تاء مربوطة، وبعدها حروف وأرقام بس */
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
  .replace(/[\u0623\u0625\u0622\u0627]/g, 'ا')
  .replace(/[\u0649\u0626]/g, 'ي')
  .replace(/\u0624/g, 'و')
  .replace(/\u0629/g, 'ه')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();
const AR_RULES = K_RULES.map(([c, , ar]) => [c, ar.map(norm)]);
const hasAr = (s) => /[\u0600-\u06FF]/.test(s);

function classify(title) {
  const s = String(title || '');
  const ns = hasAr(s) ? norm(s) : '';
  for (let i = 0; i < K_RULES.length; i++) {
    const [cat, re] = K_RULES[i];
    if (re.test(s)) return cat;
    if (ns && AR_RULES[i][1].some((k) => ns.includes(k))) return cat;
  }
  return 'other';
}

/* ---------- 2. كلمات اسم الشركة المميزة (فلتر الضوضاء) ---------- */
const STOP = new Set([
  'البورصه', 'مصر', 'ش م م', 'شركه', 'مجموعه', 'ايجيبت', 'القابضه',
  'موشر', 'السوق', 'سوق', 'اسهم', 'الاسهم', 'تداول', 'تداولات', 'بورصه',
  'egypt', 'egyptian', 'market', 'markets', 'stocks', 'stock', 'index',
  'bourse', 'exchange', 'shares', 'trading', 'group', 'holding', 'company',
  'co', 'corp', 'corporation', 'the', 'and', 'for', 'of', 'sae', 'plc'
]);
function nameTokens(...names) {
  const out = new Set();
  for (const n of names) {
    for (const w of norm(n).split(' ')) {
      if (w.length >= 4 && !STOP.has(w)) out.add(w);
    }
  }
  return [...out];
}
/* الكلمة لازم تكون كلمة كاملة في اللاتيني، وجزء من كلمة في العربي
   (عشان السوابق: والقلعة، بالقاهرة، للزيوت). بترجع أول موضع للكلمة. */
function matchPos(title, token) {
  const nt = norm(title);
  if (hasAr(token)) return nt.indexOf(token);
  const m = new RegExp('\\b' + token + '\\b').exec(nt);
  return m ? m.index : -1;
}
/* عناوين لفّة السوق: المؤشر والجلسة، مش خبر شركة حتى لو الاسم فيها */
const WRAP_RE = /\b(egx\s*30|egx\s*70|egx\s*100|egx closes|egyptian stocks|bourse|stocks to watch)\b/i;
const WRAP_AR = ['ايجي اكس 30', 'موشر البورصه', 'ختام التعاملات', 'مستهل التعاملات', 'تداولات اليوم',
  'الاسهم النشطه', 'ابرز الاسهم', 'بورصه مصر ترتفع', 'بورصه مصر تنخفض',
  'موشر egx70', 'موشر egx 70', 'موشر egx100', 'موشر egx 100',
  'اغلاق مرتفع', 'اغلاق منخفض', 'جلسه اليوم', 'اداء البورصه'].map(norm);
function isWrap(title) {
  if (WRAP_RE.test(title)) return true;
  const nt = norm(title);
  return WRAP_AR.some((k) => nt.includes(k));
}

/* ---------- 3. قراءة اللقطة من index.html ---------- */
const html0 = fs.readFileSync(HTML, 'utf8');
if (html0.indexOf(KEY) !== html0.lastIndexOf(KEY)) die('مفتاح __EGX_DATA__ ظاهر أكتر من مرة');
const iKey = html0.indexOf(KEY);
if (iKey < 0) die('مفيش __EGX_DATA__ في index.html');
const start = iKey + KEY.length;
const end = html0.indexOf('\n', start);
if (end < 0) die('مش لاقي آخر سطر البيانات');
const spanOld = html0.slice(start, end);
const jsonOld = spanOld.replace(/;$/, '');
if (jsonOld === spanOld) die('سطر البيانات مش منتهي بـ ;');
const prefix = html0.slice(0, start);
const suffix = html0.slice(end);
const data = JSON.parse(jsonOld);
const stocks = data.stocks;
if (!Array.isArray(stocks) || !stocks.length) die('اللقطة مفيهاش أسهم');
if (!data.news || typeof data.news !== 'object' || Array.isArray(data.news)) die('مفيش بلوك news في اللقطة');
const keysOld = Object.keys(data);
const nStocks = stocks.length;
const newsOld = data.news;
const newsKeysOld = Object.keys(newsOld);
const beforeNews = new Map(newsKeysOld.map((k) => [k, JSON.stringify(newsOld[k])]));
const itemsBefore = newsKeysOld.reduce((n, k) => n + JSON.parse(beforeNews.get(k) || '[]').length, 0);
/* بصمة الأصل قبل أي تعديل — الحرس بيقارن بيها، مش بالكائن بعد ما اتعدّل */
const origTop = new Map(keysOld.map((k) => [k, JSON.stringify(data[k])]));
const stocksOrig = JSON.stringify(stocks);
const stocksOrigArr = JSON.parse(stocksOrig);

/* ---------- 4. الجلب ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: '*/*' },
    signal: AbortSignal.timeout(TIMEOUT)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
}
/* قاطع: لو مصدر رفض 10 مرات والرفض أغلب المحاولات، بنوقف نكلمه للآخر.
   Google بيرد 503 لما تتكرر عليه كتير، ومن غير القاطع الراند بيقعد ساعات. */
const BREAK = { tv: { att: 0, fail: 0, off: false }, gar: { att: 0, fail: 0, off: false }, gen: { att: 0, fail: 0, off: false } };
/* مسافة بين طلبات Google: الراند كان بيرمي ~600 طلب في 10 ثواني، وده اللي
   جاب 429. 200 مللي بين كل طلبين = حوالي 5 طلبات في الثانية. تتغير من
   البيئة (EGX_NEWS_GAP_MS) لو محتاج تشغيل أسرع بإيدك. */
const GAP_MS = Number(process.env.EGX_NEWS_GAP_MS || 200);
let lastGoogle = 0;
async function googleGate() {
  const now = Date.now();
  const wait = lastGoogle + GAP_MS - now;
  lastGoogle = Math.max(now, lastGoogle + GAP_MS);
  if (wait > 0) await sleep(wait);
}
async function fetchWith(key, fn) {
  const b = BREAK[key];
  if (b.off) return { ok: false, off: true, err: 'قاطع مفتوح' };
  if (key !== 'tv') await googleGate();
  b.att++;
  const r = await withRetry(fn);
  if (!r.ok) { b.fail++; if (b.fail >= 10 && b.fail / b.att >= 0.8) b.off = true; }
  return r;
}
async function withRetry(fn) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return { ok: true, value: await fn() }; }
    catch (e) {
      if (attempt === 1) return { ok: false, err: (e && e.message) || String(e) };
      await sleep(700);
    }
  }
}

const cairoDate = (sec) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date(sec * 1000));

/* RSS: بنقراه بنفسنا — title, link, pubDate, source */
function xmlText(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#8217;/g, '’').replace(/&#8211;/g, '–')
    .replace(/&amp;/g, '&').trim();
}
function parseRss(xml) {
  const out = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  const tag = (block, name) => {
    const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)<\\/' + name + '>').exec(block);
    return m ? xmlText(m[1]) : null;
  };
  let m;
  while ((m = itemRe.exec(xml))) {
    const b = m[1];
    const title = tag(b, 'title'), link = tag(b, 'link'), pub = tag(b, 'pubDate');
    if (!title || !link || !pub) continue;
    out.push({ title, link, pub, source: tag(b, 'source') });
  }
  return out;
}
/* Google بيلزق « - اسم المصدر» في آخر العنوان؛ اللقطة مش فيها اللاحقة دي */
function stripSuffix(title, sourceName) {
  if (!sourceName) return title;
  const tail = ' - ' + sourceName;
  return title.endsWith(tail) ? title.slice(0, -tail.length).trim() : title;
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'Google News'; } };

function tvUrl(t) {
  return `${TV}?filter=lang%3Aen&filter=symbol%3AEGX%3A${encodeURIComponent(t)}&client=web`;
}
function gUrl(q, lang) {
  return lang === 'ar'
    ? `${G}?q=${encodeURIComponent(q)}&hl=ar&gl=EG&ceid=EG:ar`
    : `${G}?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
}

/* ---------- 5. جمع المصادر لكل كود ---------- */
const S = {
  tv: { ok: 0, fail: 0, items: 0 },
  gar: { ok: 0, fail: 0, items: 0, kept: 0, drop: 0, skip: 0, sport: 0, dup: 0, wrap: 0 },
  gen: { ok: 0, fail: 0, items: 0, kept: 0, drop: 0, skip: 0, sport: 0, dup: 0, wrap: 0 },
  dropBy: []            /* [ticker, dropped] للطباعة */
};
/* عناوين مش أخبار شركات أصلًا: مباريات ونتائج فرق (فيه شركات مصرية
   اسمها زي اسم فريق كورة، زي Eastern Company) */
const NOT_NEWS = /\b(live score|scores?|lineups?|h2h|head[- ]to[- ]head|odds|fixtures?|match preview|half[- ]?time|full[- ]?time|vs\.?|fc|sc)\b/i;
const got = new Map();

async function collect(st) {
  const r = { tv: [], gar: [], gen: [], fails: 0, dropAr: 0, dropEn: 0 };

  /* 1) TradingView */
  const tv = await fetchWith('tv', async () => {
    const j = JSON.parse(await getText(tvUrl(st.t)));
    if (!j || !Array.isArray(j.items)) throw new Error('رد مش متوقع');
    return j.items;
  });
  if (tv.ok) { S.tv.ok++; S.tv.items += tv.value.length; r.tv = tv.value; }
  else { S.tv.fail++; r.fails++; }

  /* 2) Google News — عربي وإنجليزي، كل واحد بكلمات اسمه */
  const qs = [
    ['gar', '"' + st.ar + '" البورصة', 'ar', nameTokens(st.ar)],
    ['gen', '"' + st.en + '" Egypt', 'en', nameTokens(st.en)]
  ];
  for (const [key, q, lang, tokens] of qs) {
    if (!tokens.length) { S[key].skip++; continue; }
    const res = await fetchWith(key, async () => parseRss(await getText(gUrl(q, lang))));
    if (!res.ok) { S[key].fail++; r.fails++; continue; }
    S[key].ok++;
    S[key].items += res.value.length;
    for (const it of res.value) {
      /* الفحص على العنوان اللي هيتخزن بالظبط (بعد شيل لاحقة المصدر)،
         وإلا الخبر يعدي هنا ويرجع يتحسب ضوضاء في التشغيل اللي بعده */
      const title = stripSuffix(String(it.title || '').trim(), it.source);
      if (NOT_NEWS.test(title)) { S[key].sport++; continue; }
      if (isWrap(title)) { S[key].wrap++; continue; }
      if (!tokens.some((k) => matchPos(title, k) >= 0)) { S[key].drop++; if (key === 'gar') r.dropAr++; else r.dropEn++; continue; }
      S[key].kept++;
      r[key].push({ ...it, title });
    }
  }
  if (r.dropAr + r.dropEn) S.dropBy.push([st.t, r.dropAr + r.dropEn]);
  got.set(st.t, r);
}

let next = 0;
async function worker() {
  for (;;) {
    const i = next++;
    if (i >= stocks.length) return;
    await collect(stocks[i]);
  }
}
await Promise.all(Array.from({ length: Math.min(CONC, stocks.length) }, () => worker()));

const tickers = stocks.map((o) => o.t);
const badTickers = tickers.filter((t) => got.get(t).fails === 3);
const totalFetched = [...got.values()].reduce((n, r) => n + r.tv.length + r.gar.length + r.gen.length, 0);
if (!totalFetched) die('مفيش أي خبر رجع من أي مصدر (' + tickers.length + ' كود) — مفيش كتابة');

/* ---------- 6. التحويل والترتيب وشيل المكرر ---------- */
function tvItem(it) {
  const pub = Number(it && it.published);
  const title = String((it && it.title) || '').trim();
  const sp = String((it && it.storyPath) || '');
  if (!Number.isFinite(pub) || pub <= 0 || !title || !sp) return null;
  return {
    d: cairoDate(pub), t: title,
    s: it.provider && it.provider.name ? String(it.provider.name) : 'TradingView',
    u: 'https://www.tradingview.com' + (sp.startsWith('/') ? sp : '/' + sp),
    k: classify(title), _pub: pub, _id: String(it.id || '')
  };
}
function gItem(it) {
  const pub = Date.parse(it.pub);
  if (!Number.isFinite(pub)) return null;
  const sName = it.source || hostOf(it.link);
  const title = stripSuffix(String(it.title || '').trim(), it.source);
  if (!title || !it.link) return null;
  return {
    d: cairoDate(pub / 1000), t: title, s: sName, u: it.link,
    k: classify(title), g: 1, _pub: pub / 1000, _id: String(it.link)
  };
}
function pack(list, mapper, statKey) {
  const seenId = new Set(), seenTitle = new Set(), kept = [], out = [];
  const mapped = list.map(mapper).filter(Boolean).sort((a, b) => b._pub - a._pub);
  for (const it of mapped) {
    const nt = norm(it.t);
    if ((it._id && seenId.has(it._id)) || seenTitle.has(nt)) continue;
    if (it._id) seenId.add(it._id);
    seenTitle.add(nt);
    /* Google بيرجع نفس الخبر من كذا جريدة بصياغات قريبة؛ بنشيل القريب
       عشان 6 خانات ما يتملوش بنسخ من خبر واحد */
    if (statKey) {
      const toks = new Set(nt.split(' ').filter(Boolean));
      let dup = false;
      for (const k of kept) {
        let same = 0;
        for (const w of toks) if (k.has(w)) same++;
        const uni = toks.size + k.size - same;
        if (uni && same / uni >= 0.75) { dup = true; break; }
      }
      if (dup) { S[statKey].dup++; continue; }
      kept.push(toks);
    }
    out.push(it);
    if (out.length >= MAX) break;
  }
  return out;
}
const strip = (it) => (it.g ? { d: it.d, t: it.t, s: it.s, u: it.u, k: it.k, g: 1 } : { d: it.d, t: it.t, s: it.s, u: it.u, k: it.k });

/* ---------- 7. الدمج ---------- */
const byDateDesc = (a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0);
const changes = [];
const added = [];
let withNews = 0, emptyAll = 0, filled = 0, addG = 0, addTV = 0, purged = 0;

for (const st of stocks) {
  const t = st.t;
  const r = got.get(t);
  const items = [
    ...pack(r.tv, tvItem),
    ...pack(r.gar, gItem, 'gar'),
    ...pack(r.gen, gItem, 'gen')
  ];
  const old0 = Array.isArray(newsOld[t]) ? newsOld[t] : [];
  /* عناوين لفّة السوق اللي اتخزنت قبل كده بتتشال بنفس القائمة، وإلا
     الخبر الرديء يفضل مكانه للأبد لأن الدمج بيسيب المتخزن زي ما هو */
  const old = old0.filter((x) => !(x && x.g && isWrap(x.t)));
  purged += old0.length - old.length;
  if (!items.length && old.length === old0.length) { emptyAll++; continue; }
  withNews++;
  let merged;
  if (REPLACE) merged = items.map(strip).sort(byDateDesc).slice(0, MAX);
  else {
    const have = new Set(old.map((o) => norm(o && o.t)));
    const add = items.filter((it) => !have.has(norm(it.t))).map(strip);
    merged = old.concat(add).sort(byDateDesc).slice(0, MAX);
  }
  if (JSON.stringify(merged) === JSON.stringify(old0)) continue;
  if (!old0.length) filled++;
  for (const m of merged) {
    if (old.some((o) => norm(o && o.t) === norm(m.t))) continue;
    added.push({ t, ...m });
    if (m.g) addG++; else addTV++;
  }
  newsOld[t] = merged;
  const om = old0.map((o) => o && o.d).sort().pop() || null;
  const nm = merged.map((o) => o.d).sort().pop() || null;
  changes.push({ t, before: old0, after: merged, beforeJson: JSON.stringify(old0), afterJson: JSON.stringify(merged), om, nm });
}

/* ---------- 8. الطباعة ---------- */
const catCount = (list) => {
  const c = {};
  for (const x of CATS) c[x] = 0;
  for (const it of list) c[it.k] = (c[it.k] || 0) + 1;
  return c;
};
const allAfter = Object.keys(newsOld).flatMap((k) => newsOld[k] || []);
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) : '0.0') + '%';

console.log('== egx-news — TradingView + Google News RSS ==');
printBase();
console.log(`أكواد في اللقطة: ${tickers.length} · اتخطّت (كل المصادر فشلت): ${badTickers.length}` +
  (badTickers.length ? ` (${badTickers.slice(0, 8).join(', ')})` : ''));
console.log(`TradingView: نجح ${S.tv.ok} · فشل ${S.tv.fail} · أخبار راجعة ${S.tv.items}`);
for (const [key, label] of [['gar', 'Google عربي'], ['gen', 'Google إنجليزي']]) {
  const s = S[key];
  console.log(`${label}: نجح ${s.ok} · فشل ${s.fail} · استعلامات اتخطّت (مفيش كلمة مميزة) ${s.skip} · ` +
    `رجع ${s.items} خبر · اتشال كضوضاء ${s.drop} (${pct(s.drop, s.items)}) · ` +
    `اتشال لفّة سوق ${s.wrap} · اتشال عنوان مش خبر ${s.sport} · اتشال تكرار قريب ${s.dup} · اتقبل ${s.kept}`);
}
const opened = Object.keys(BREAK).filter((k) => BREAK[k].off);
if (opened.length) console.log('  ⚠ قاطع مفتوح (المصدر رفض أغلب المحاولات فاتوقفنا عنه): ' + opened.join(' · ') +
  ' — البلوك سايب اللي عنده زي ما هو، وشغّل تاني بعد شوية.');
const noiseTop = S.dropBy.slice().sort((a, b) => b[1] - a[1]).slice(0, 8);
if (noiseTop.length) console.log('  أكتر أكواد اتشال عنها ضوضاء: ' + noiseTop.map(([t, n]) => `${t} ${n}`).join(' · '));

console.log(`\nسياسة الكتابة: ${REPLACE ? 'استبدال بالجديد بس (--replace)' : 'دمج — الأحدث من الموجود + الجديد، بحد أقصى ' + MAX}`);
console.log(`بلوك الأخبار قبل: ${newsKeysOld.length} كود · ${itemsBefore} خبر`);
console.log(`بلوك الأخبار بعد: ${Object.keys(newsOld).length} كود · ${allAfter.length} خبر · دخل جديد: ${added.length} ` +
  `(Google ${addG} · TradingView ${addTV})` + (filled ? ` · أكواد كانت فاضية واتعمرت: ${filled}` : ''));
console.log(`أكواد رجعت أخبار: ${withNews} · أكواد رجعت فاضية من كل المصادر: ${emptyAll}`);
const adv = changes.filter((c) => c.om && c.nm && c.nm > c.om).length;
const back = changes.filter((c) => c.om && c.nm && c.nm < c.om).length;
console.log(`أكواد اتغيرت: ${changes.length} · أحدث خبر اتقدّم للأمام: ${adv} · رجع لورا: ${back}`);
console.log(`اتشال من البلوك المتخزن (نفس القواعد على أخبار Google القديمة): ${purged} خبر`);

const gAll = allAfter.filter((x) => x.g).length;
console.log(`مصدر أول ${MAX} أخبار لكل سهم: Google ${gAll} (${pct(gAll, allAfter.length)}) · TradingView ${allAfter.length - gAll} (${pct(allAfter.length - gAll, allAfter.length)})`);
const newestSplit = Object.keys(newsOld).map((k) => (newsOld[k] || [])[0]).filter(Boolean);
const gTop = newestSplit.filter((x) => x.g).length;
console.log(`  أحدث خبر لكل سهم: Google ${gTop} كود · TradingView ${newestSplit.length - gTop} كود`);

const distNew = catCount(added);
console.log(`\nتوزيع تصنيف الأخبار الجديدة (${added.length}):`);
for (const k of CATS) if (distNew[k]) console.log(`  ${k.padEnd(11)} ${String(distNew[k]).padStart(4)}  ${pct(distNew[k], added.length)}`);
const distAll = catCount(allAfter);
console.log('توزيع البلوك كله بعد التحديث (' + allAfter.length + '):');
console.log('  ' + CATS.map((k) => `${k} ${distAll[k]}`).join(' · '));

const fmt = (v) => (v === null || v === undefined ? '—' : String(v));
const ex = changes.slice().sort((a, b) => (b.nm || '').localeCompare(a.nm || '')).slice(0, 3);
if (ex.length) {
  console.log('\n٣ أمثلة قبل/بعد:');
  for (const c of ex) {
    console.log(`  ${c.t}: ${c.before.length} خبر (أحدث ${fmt(c.om)}) → ${c.after.length} خبر (أحدث ${fmt(c.nm)})`);
    const b = c.before[0], a = c.after[0];
    if (b) console.log(`     قبل:  [${fmt(b.k)}] ${fmt(b.d)} · ${fmt(b.s)}${b.g ? ' (Google)' : ''} · ${String(b.t).slice(0, 74)}`);
    if (a) console.log(`     بعد:  [${fmt(a.k)}] ${fmt(a.d)} · ${fmt(a.s)}${a.g ? ' (Google)' : ''} · ${String(a.t).slice(0, 74)}`);
  }
} else console.log('\nمفيش أي كود اتغير.');

/* ---------- 9. الكتابة ---------- */
if (!changes.length) { console.log('\nمفيش أي تغيير — الملف زي ما هو.'); process.exit(0); }
if (!WRITE) { console.log('\nتجربة بس — مفيش كتابة. استخدم --write عشان تكتب.'); process.exit(0); }

const spanNew = JSON.stringify(data) + ';';
const out = prefix + spanNew + suffix;
const sizeBefore = Buffer.byteLength(html0, 'utf8');
const sizeAfter = Buffer.byteLength(out, 'utf8');
fs.writeFileSync(HTML, out);

/* ---------- 10. التحقق بعد الكتابة ---------- */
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
  if (k === 'news') continue;
  if (JSON.stringify(data2[k]) !== origTop.get(k)) fail('القيمة ' + k + ' اتغيرت');
}
if (JSON.stringify(data2.stocks) !== stocksOrig) fail('بلوك الأسهم اتغير');
for (let i = 0; i < nStocks; i++) {
  const a = stocksOrigArr[i], b = data2.stocks[i];
  if (a.t !== b.t) fail('ترتيب الأسهم اتغير عند ' + a.t);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail('سهم اتغير: ' + a.t);
}
const touched = new Set(changes.map((c) => c.t));
for (const k of newsKeysOld) {
  if (touched.has(k)) continue;
  if (JSON.stringify(data2.news[k]) !== beforeNews.get(k)) fail('news.' + k + ' اتغير من غير ما نخطط');
}
for (const k of keysNew) if (!keysOld.includes(k)) fail('مفتاح جديد ظهر: ' + k);
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
for (const k of Object.keys(data2.news)) {
  const list = data2.news[k];
  if (!Array.isArray(list)) fail('news.' + k + ' مش مصفوفة');
  if (list.length > MAX) fail('news.' + k + ' فيه أكتر من ' + MAX);
  let prev = null;
  for (const it of list) {
    if (!it || typeof it !== 'object') fail('news.' + k + ' فيه عنصر مش كائن');
    for (const f of Object.keys(it)) if (!['d', 't', 's', 'u', 'k', 'g'].includes(f)) fail('حقل غريب في news.' + k + ': ' + f);
    if (!dateRe.test(String(it.d || ''))) fail('تاريخ غلط في news.' + k + ': ' + it.d);
    for (const f of ['t', 's', 'u']) if (typeof it[f] !== 'string' || !it[f]) fail('حقل ' + f + ' ناقص في news.' + k);
    if (!CATS.includes(it.k)) fail('تصنيف مش معروف في news.' + k + ': ' + it.k);
    if (prev && it.d > prev) fail('ترتيب التواريخ مش من الأحدث في news.' + k);
    prev = it.d;
  }
}
for (const c of changes) {
  if (JSON.stringify(data2.news[c.t]) !== c.afterJson) fail('news.' + c.t + ' مش زي ما خططنا');
}

console.log(`\n✓ اتكتب index.html — ${changes.length} كود في بلوك الأخبار، ${added.length} خبر جديد (Google ${addG} · TradingView ${addTV})`);
console.log(`  الحجم: ${sizeBefore} → ${sizeAfter} بايت (${sizeAfter - sizeBefore >= 0 ? '+' : ''}${sizeAfter - sizeBefore}) · الأساس ${BASE.head || '—'}`);
console.log('  إعادة القراءة: عدد الأسهم والمفاتيح والقيم التانية زي ما هي، وكل سهم بايت ببايت، وشكل البلوك سليم.');
