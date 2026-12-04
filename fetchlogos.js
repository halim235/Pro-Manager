const fs = require('fs');
const path = require('path');
const https = require('https');
const ROOT = 'club_logos_folders/logos';
const UA = 'ProManagerLogoFetcher/1.0 (personal game use)';

const ALIAS = { "Wolves": "Wolverhampton Wanderers", "Brighton": "Brighton and Hove Albion", "Palace": "Crystal Palace", "Boro": "Middlesbrough", "Saints": "Southampton", "Spurs": "Tottenham Hotspur" };
const CLUBRE = /\b(f\.?\s?c\.?|football club|s\.?\s?c\.?|a\.?\s?c\.?|c\.?\s?f\.?|club|sporting|calcio|association|united|city)\b/i;
const badimg = u => /kit_body|question_book|flag_of|wiktionary|ambox|disambig|\.jpe?g|edit-|icon|logo_of_the|map_of/i.test(u);

function norm(s) {
  let t = String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/[^a-z0-9]+/g, ' ');
  const stop = { fc: 1, afc: 1, sc: 1, ac: 1, cf: 1, club: 1, cd: 1, ca: 1, sv: 1, sk: 1, fk: 1, bk: 1, as: 1, us: 1, cs: 1, es: 1, js: 1, egs: 1 };
  return t.split(' ').filter(w => w && !stop[w]).join(' ').trim();
}
function good(title, name) {
  const q = norm(name), t = norm(title), raw = String(title || '');
  if (!q || !t) return false;
  const qt = q.split(' '), tt = t.split(' ');
  const hit = qt.filter(w => w.length > 2 && tt.indexOf(w) >= 0).length;
  let sc = hit * 4;
  if (t === q) sc += 10; else if (t.indexOf(q) === 0 || q.indexOf(t) === 0) sc += 6; else if (t.indexOf(q) >= 0) sc += 6;
  if (CLUBRE.test(raw)) sc += 8; else if (t === q) sc -= 10;
  if (/^the\s/i.test(raw)) sc -= 8;
  if (/\b(cathedral|building|view|panoramio|office|museum|station|stadium tour)\b/i.test(raw)) sc -= 6;
  return sc >= 8;
}
function pickTitle(list, name) {
  let best = null, bs = 0;
  for (let i = 0; i < list.length; i++) {
    const ti = list[i]; if (!good(ti, name)) continue;
    const q = norm(name), t = norm(ti); let sc = 0;
    if (t === q) sc += 10; else if (t.indexOf(q) === 0 || t.indexOf(t) === 0) sc += 6; else if (t.indexOf(q) >= 0) sc += 6;
    if (CLUBRE.test(ti)) sc += 8; else if (t === q) sc -= 10;
    if (/^the\s/i.test(ti)) sc -= 6;
    if (/\b(city|county|province|island|river)\b/i.test(ti) && !/\b(f\.?c\.?|club)\b/i.test(ti)) sc -= 6;
    if (i === 0) sc += 1;
    if (sc > bs) { bs = sc; best = ti }
  }
  return best;
}
function parseImg(h) {
  const out = []; const re = /<img[^>]+src="([^"]+)"/g; let m;
  while ((m = re.exec(h))) {
    let u = m[1]; if (u.indexOf('//') === 0) u = 'https:' + u;
    u = u.replace(/&amp;/g, '&');
    if (!/(?:upload|thumb)\.wikimedia\.org/.test(u) || badimg(u)) continue;
    out.push(u);
  }
  let best = null, bs = -9;
  for (let i = 0; i < out.length; i++) {
    const u = out[i]; let sc = 0;
    if (/logo|crest|badge|emblem|escudo|shield/i.test(u)) sc += 8;
    else if (/\.svg/i.test(u)) sc += 6;
    else if (/\.png/i.test(u)) sc += 2;
    if (i < 3) sc += 1;
    if (sc > bs) { bs = sc; best = u }
  }
  return bs >= 4 ? best : null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
let cooldownUntil = 0;
function httpGet(url, binary) {
  return new Promise(resolve => {
    const req = https.get(url, { headers: { 'User-Agent': UA }, timeout: 25000 }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        const loc = new URL(r.headers.location, url).toString();
        return httpGet(loc, binary).then(resolve);
      }
      if (r.statusCode !== 200) { r.resume(); return resolve({ status: r.statusCode }) }
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => resolve({ status: 200, buf: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: -2 }) });
    req.on('error', () => resolve({ status: -3 }));
  });
}
async function api(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const w = cooldownUntil - Date.now(); if (w > 0) await sleep(w);
    const r = await httpGet(url, false);
    if (r.status === 200) { try { return JSON.parse(r.buf.toString('utf8')) } catch (e) { return null } }
    if (r.status === 429 || r.status >= 500) { cooldownUntil = Date.now() + 40000; continue }
    await sleep(600);
  }
  return null;
}
function imgOK(buf) {
  if (!buf || buf.length < 60) return false;
  const b = buf;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return true;
  if (b.toString('ascii', 0, 3) === 'GIF') return true;
  if (b.toString('ascii', 0, 4).replace(/^\uFEFF/, '').indexOf('<svg') >= 0) return true;
  const head = b.toString('utf8', 0, 200);
  if (head.indexOf('<svg') >= 0) return true;
  return false;
}
function fileOK(p) {
  try {
    const b = fs.readFileSync(p);
    return imgOK(b) && b.length > 200;
  } catch (e) { return false }
}

async function searchTitles(q) {
  const s = await api('https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&srlimit=5&format=json&origin=*');
  if (!s) return null;
  return ((s.query || {}).search || []).map(x => x.title);
}
async function imagesFallback(title, name) {
  const r = await api('https://en.wikipedia.org/w/api.php?action=query&titles=' + encodeURIComponent(title) + '&prop=images&imlimit=50&format=json&origin=*');
  if (!r || !r.query || !r.query.pages) return null;
  const pages = r.query.pages, imgs = [];
  for (const k in pages) (pages[k].images || []).forEach(x => imgs.push(x.title));
  const nw = norm(name).split(' ').filter(w => w.length > 2);
  let best = null, bs = -9;
  for (const t of imgs) {
    if (badimg(t) || !/\.(svg|png)$/i.test(t)) continue;
    const nt = norm(t); let sc = 0;
    if (/logo|crest|badge|emblem|escudo|shield/i.test(t)) sc += 8;
    if (/\.svg$/i.test(t)) sc += 5; else sc += 1;
    if (nw.length && nw.every(w => nt.indexOf(w) >= 0)) sc += 6;
    else if (nw.some(w => nt.indexOf(w) >= 0)) sc += 2;
    if (t.indexOf('Commons-logo') >= 0 || /wikimedia|wikipedia/i.test(t)) sc -= 20;
    if (sc > bs) { bs = sc; best = t }
  }
  if (!best || bs < 6) return null;
  const ii = await api('https://en.wikipedia.org/w/api.php?action=query&titles=' + encodeURIComponent(best) + '&prop=imageinfo&iiprop=url&iiurlwidth=250&format=json&origin=*');
  if (!ii || !ii.query || !ii.query.pages) return null;
  for (const k in ii.query.pages) {
    const info = (ii.query.pages[k].imageinfo || [])[0];
    if (info && info.thumburl) return info.thumburl;
    if (info && info.url) return info.url;
  }
  return null;
}

async function resolveAndSave(club, dest, ctry) {
  const raw = ALIAS[club] || club;
  const queries = [];
  if (CLUBRE.test(raw)) queries.push(raw);
  queries.push(raw + ' football club');
  queries.push(raw + ' ' + ctry + ' football club');
  queries.push(raw);
  const titles = [];
  for (const q of queries) {
    const list = await searchTitles(q);
    if (!list) continue;
    const t = pickTitle(list, raw);
    if (t && titles.indexOf(t) < 0) titles.push(t);
    if (titles.length >= 3) break;
  }
  if (!titles.length) return 'no-title';
  let last = 'no-image';
  for (const title of titles) {
    const p = await api('https://en.wikipedia.org/w/api.php?action=parse&page=' + encodeURIComponent(title) + '&prop=text&section=0&format=json&origin=*');
    let url = null;
    if (p && p.parse) url = parseImg(p.parse.text && p.parse.text['*'] ? p.parse.text['*'] : '');
    if (!url) url = await imagesFallback(title, raw);
    if (!url) { last = 'no-image'; continue }
    const img = await httpGet(url, true);
    if (img.status !== 200 || !imgOK(img.buf)) { last = 'download-failed'; continue }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, img.buf);
    return 'ok';
  }
  return last;
}

function readManifest() {
  const raw = fs.readFileSync(path.join(ROOT, 'clubs_manifest.csv'), 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.trim().split(/\r?\n/).slice(1);
  const out = [];
  for (const line of lines) {
    const m = line.match(/^([^,]+),([^,]+),([^,]+),(.+),([^,]+)$/);
    if (!m) continue;
    out.push({ cont: m[1], ctry: m[2], div: m[3], club: m[4], file: m[5] });
  }
  return out;
}

(async () => {
  const rows = readManifest();
  const PRI = { Europe: 0, Africa: 1, 'Asia and Oceania': 2, Americas: 3 };
  const todo = [];
  for (const r of rows) {
    const dest = path.join(ROOT, r.cont, r.ctry, r.div, r.file);
    if (!fileOK(dest)) todo.push({ ...r, dest });
  }
  todo.sort((x,y)=>(PRI[x.cont]??9)-(PRI[y.cont]??9));
  console.log('manifest', rows.length, 'to fetch', todo.length);
  const fails = [];
  let idx = 0, active = 0, done = 0, ok = 0, fail = 0;
  const CONC = 3;
  const saveFail = () => fs.writeFileSync('club_logos_folders/fetch_failures.txt',
    fails.map(f => f.path + ' | ' + f.club + ' | ' + f.reason).join('\n') + '\n');
  await new Promise(resolveAll => {
    function spawn() {
      while (active < CONC && idx < todo.length) {
        const t = todo[idx++]; active++;
        resolveAndSave(t.club, t.dest, t.ctry).then(reason => {
          if (reason === 'ok') ok++; else { fail++; fails.push({ club: t.club, path: path.relative(ROOT, t.dest), reason }); }
        }).catch(e => { fail++; fails.push({ club: t.club, path: path.relative(ROOT, t.dest), reason: 'err:' + e.message }) })
          .finally(() => {
            done++; active--;
            if (done % 25 === 0) { saveFail(); console.log(done + '/' + todo.length, 'ok', ok, 'fail', fail); }
            if (done === todo.length) { saveFail(); resolveAll() } else spawn();
          });
        if (active >= CONC) break;
      }
      if (!active && idx >= todo.length) { saveFail(); resolveAll() }
    }
    spawn();
  });
  saveFail();
  console.log('DONE ok', ok, 'fail', fail);
})();
