// Page de téléchargement PDF : /d/<slug> (page), /q/<slug> (QR), /t/<slug> (fichier), /admin (gestion + statistiques)
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...h } });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rnd = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const cookie = (req, n) => (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(n + '='))?.slice(n.length + 1);
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|skype|curl|wget|python|headless|monitor/i;
const MAX = 95 * 1024 * 1024;
const SRC = (u) => (u.searchParams.get('s') === 'qr' ? 'qr' : 'lien');

async function pbkdf2(code, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
}
const device = (ua) => (/iphone|ipad/i.test(ua) ? 'iPhone / iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'Mac' : 'Autre');

const T = {
  fr: { get: 'Télécharger le PDF', gone: 'Document indisponible', goneTxt: "Ce lien n'est plus actif ou l'adresse est incorrecte.", mb: 'Mo' },
  en: { get: 'Download the PDF', gone: 'Document unavailable', goneTxt: 'This link is no longer active or the address is wrong.', mb: 'MB' },
  ar: { get: 'تحميل ملف PDF', gone: 'المستند غير متوفر', goneTxt: 'هذا الرابط لم يعد يعمل أو أن العنوان غير صحيح.', mb: 'ميغابايت' },
};
const lang = (req) => { const l = (req.headers.get('accept-language') || 'fr').slice(0, 2).toLowerCase(); return T[l] ? l : 'fr'; };

function page(req, title, body, status = 200, extra = {}) {
  const l = lang(req);
  return new Response(`<!doctype html><html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/style.css"></head><body class="pub">${body}</body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', ...extra } });
}
const gone = (req) => { const t = T[lang(req)]; return page(req, t.gone, `<main class="carte"><h1>${t.gone}</h1><p>${t.goneTxt}</p></main>`, 404); };

// Enregistre une vue ou un téléchargement. Ignore les robots et les doubles clics (même appareil, 10 s).
async function track(req, env, doc, kind, src, visitor) {
  const ua = req.headers.get('user-agent') || '';
  if (!ua || BOT.test(ua) || req.method !== 'GET' || /prefetch/i.test(req.headers.get('sec-purpose') || req.headers.get('purpose') || '')) return;
  const now = Date.now();
  await env.DB.prepare(`INSERT INTO events(doc,kind,src,ts,visitor,country,device) SELECT ?1,?2,?3,?4,?5,?6,?7
    WHERE NOT EXISTS (SELECT 1 FROM events WHERE doc=?1 AND kind=?2 AND visitor=?5 AND ts>?8)`)
    .bind(doc.id, kind, src, now, visitor, req.cf?.country || '', device(ua), now - 10000).run();
}
function visitorOf(req) {
  const v = cookie(req, 'v');
  if (v && /^[0-9a-f]{24}$/.test(v)) return [v, {}];
  const n = rnd(12);
  return [n, { 'set-cookie': `v=${n}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` }];
}

async function publicRoute(req, env, ctx, url, kind, slug) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
  if (kind === 'q') return new Response(null, { status: 302, headers: { location: `/d/${slug}?s=qr`, 'cache-control': 'no-store' } });
  const doc = await env.DB.prepare('SELECT * FROM docs WHERE slug=? AND active=1').bind(slug).first();
  if (!doc) return gone(req);
  const src = SRC(url);
  const [visitor, h] = visitorOf(req);
  const safeTrack = (k) => ctx.waitUntil(track(req, env, doc, k, src, visitor).catch((e) => console.error('stat', e)));
  if (kind === 'd') {
    safeTrack('vue');
    const l = lang(req), t = T[l];
    const mb = (doc.size / 1048576).toLocaleString(l === 'ar' ? 'ar-MA' : l, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    return page(req, doc.title, `<main class="carte">${doc.logo ? '<img class="logo" src="/logo.png" alt="STIHL">' : ''}
      <h1 dir="auto">${esc(doc.title)}</h1>${doc.descr ? `<p class="descr" dir="auto">${esc(doc.descr)}</p>` : ''}
      <a class="btn grand" href="/t/${doc.slug}${src === 'qr' ? '?s=qr' : ''}">${t.get}</a><p class="petit">PDF · <bdi>${mb} ${t.mb}</bdi></p></main>`, 200, h);
  }
  const obj = await env.FILES.get(doc.r2key, { range: req.headers });
  if (!obj) return gone(req);
  const ascii = doc.filename.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'document.pdf';
  const enc = encodeURIComponent(doc.filename).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const head = new Headers({ ...h, 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${enc}`, 'cache-control': 'private, no-store', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', etag: obj.httpEtag });
  let status = 200, start = 0, len = obj.size;
  if (req.headers.get('range') && obj.range) {
    const r = obj.range;
    start = r.suffix !== undefined ? Math.max(0, obj.size - r.suffix) : r.offset || 0;
    len = Math.min(r.length ?? obj.size - start, obj.size - start);
    status = 206; head.set('content-range', `bytes ${start}-${start + len - 1}/${obj.size}`);
  }
  head.set('content-length', String(len));
  if (start === 0) safeTrack('dl'); // les reprises partielles ne comptent pas deux fois
  if (req.method === 'HEAD') { await obj.body?.cancel(); return new Response(null, { status, headers: head }); }
  return new Response(obj.body, { status, headers: head });
}

async function session(req, env) {
  const s = cookie(req, 'adm');
  return !!s && !!(await env.DB.prepare('SELECT 1 FROM sessions WHERE h=? AND exp>?').bind(await sha(s), Date.now()).first());
}
async function openSession(env) {
  const s = rnd(32), age = 90 * 86400;
  await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE exp<?').bind(Date.now()), env.DB.prepare('INSERT INTO sessions VALUES(?,?)').bind(await sha(s), Date.now() + age * 1000)]);
  return J({ ok: 1 }, 200, { 'set-cookie': `adm=${s}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict` });
}
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const csv = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };

async function storePdf(req, env) {
  const size = Number(req.headers.get('content-length'));
  if (!size || !req.body) return { err: J({ e: 'Fichier vide.' }, 400) };
  if (size > MAX) return { err: J({ e: 'Fichier trop lourd (95 Mo maximum).' }, 413) };
  const key = `pdf/${rnd(16)}.pdf`;
  const o = await env.FILES.put(key, req.body, { httpMetadata: { contentType: 'application/pdf' } });
  const top = await env.FILES.get(key, { range: { offset: 0, length: 1024 } });
  if (!top || !(await top.text()).includes('%PDF-')) { await env.FILES.delete(key); return { err: J({ e: "Ce fichier n'est pas un PDF." }, 400) }; }
  return { key, size: o.size };
}

async function api(req, env, url) {
  const p = url.pathname.slice(5), m = req.method;
  if (m !== 'GET' && req.headers.get('origin') !== url.origin) return J({ e: 'Origine refusée.' }, 403);
  if (p === 'etat') return J({ configure: !!(await env.DB.prepare("SELECT 1 FROM conf WHERE k='code'").first()), connecte: await session(req, env) });
  if (p === 'connexion' && m === 'POST') {
    if (env.RL && !(await env.RL.limit({ key: req.headers.get('cf-connecting-ip') || 'x' })).success) return J({ e: 'Trop d’essais. Réessayez dans une minute.' }, 429);
    const code = String((await req.json().catch(() => ({}))).code || '');
    if (code.length > 200) return J({ e: 'Code incorrect.' }, 401);
    const row = await env.DB.prepare("SELECT v FROM conf WHERE k='code'").first();
    if (!row) { // première ouverture : le propriétaire choisit son code
      if (code.length < 8) return J({ e: 'Choisissez un code d’au moins 8 caractères.' }, 400);
      const salt = rnd(16);
      const r = await env.DB.prepare("INSERT OR IGNORE INTO conf VALUES('code',?)").bind(`${salt}:${await pbkdf2(code, salt)}`).run();
      return r.meta.changes ? openSession(env) : J({ e: 'Un code existe déjà.' }, 409);
    }
    const [salt, h] = row.v.split(':');
    return (await sha(await pbkdf2(code, salt))) === (await sha(h)) ? openSession(env) : J({ e: 'Code incorrect.' }, 401);
  }
  if (!(await session(req, env))) return J({ e: 'Connexion requise.' }, 401);
  if (p === 'deconnexion' && m === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE h=?').bind(await sha(cookie(req, 'adm'))).run();
    return J({ ok: 1 }, 200, { 'set-cookie': 'adm=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  }
  if (p === 'docs' && m === 'GET') {
    const r = await env.DB.prepare(`SELECT d.id,d.slug,d.title,d.descr,d.filename,d.size,d.logo,d.active,d.created,
      (SELECT COUNT(*) FROM events e WHERE e.doc=d.id AND e.kind='dl') dl FROM docs d ORDER BY d.id DESC`).all();
    return J(r.results);
  }
  const name = () => { const n = text(url.searchParams.get('nom'), 150).replace(/[\/\\\x00-\x1f]/g, '-') || 'document.pdf'; return /\.pdf$/i.test(n) ? n : n + '.pdf'; };
  if (p === 'docs' && m === 'POST') {
    const title = text(url.searchParams.get('titre'), 120);
    if (!title) return J({ e: 'Donnez un titre au document.' }, 400);
    const f = await storePdf(req, env); if (f.err) return f.err;
    const base = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '');
    const slug = (base ? base + '-' : '') + rnd(2);
    const r = await env.DB.prepare('INSERT INTO docs(slug,title,descr,filename,size,r2key,logo,created) VALUES(?,?,?,?,?,?,?,?)')
      .bind(slug, title, text(url.searchParams.get('descr'), 400), name(), f.size, f.key, url.searchParams.get('logo') === '0' ? 0 : 1, Date.now()).run();
    return J({ id: r.meta.last_row_id, slug });
  }
  const g = p.match(/^docs\/(\d+)(?:\/(fichier|stats|csv))?$/);
  if (!g) return J({ e: 'Introuvable.' }, 404);
  const doc = await env.DB.prepare('SELECT * FROM docs WHERE id=?').bind(g[1]).first();
  if (!doc) return J({ e: 'Document introuvable.' }, 404);
  if (!g[2] && m === 'PATCH') {
    const b = await req.json().catch(() => ({}));
    const title = b.title === undefined ? doc.title : text(b.title, 120);
    if (!title) return J({ e: 'Le titre est obligatoire.' }, 400);
    await env.DB.prepare('UPDATE docs SET title=?,descr=?,logo=?,active=? WHERE id=?')
      .bind(title, b.descr === undefined ? doc.descr : text(b.descr, 400), b.logo === undefined ? doc.logo : +!!b.logo, b.active === undefined ? doc.active : +!!b.active, doc.id).run();
    return J({ ok: 1 });
  }
  if (!g[2] && m === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM events WHERE doc=?').bind(doc.id), env.DB.prepare('DELETE FROM docs WHERE id=?').bind(doc.id)]);
    await env.FILES.delete(doc.r2key);
    return J({ ok: 1 });
  }
  if (g[2] === 'fichier' && m === 'PUT') { // nouvelle version : même lien, même QR, mêmes statistiques
    const f = await storePdf(req, env); if (f.err) return f.err;
    await env.DB.prepare('UPDATE docs SET filename=?,size=?,r2key=? WHERE id=?').bind(name(), f.size, f.key, doc.id).run();
    await env.FILES.delete(doc.r2key);
    return J({ ok: 1 });
  }
  const tz = Math.max(-840, Math.min(840, parseInt(url.searchParams.get('tz')) || 0)) * 60000; // décalage horaire de l'appareil
  if (g[2] === 'stats' && m === 'GET') {
    const days = [7, 30, 90, 365].includes(+url.searchParams.get('jours')) ? +url.searchParams.get('jours') : 30;
    const today = Math.floor((Date.now() + tz) / 86400000), from = (today - days + 1) * 86400000 - tz;
    const q = (s, ...b) => env.DB.prepare(s).bind(...b);
    const W = 'FROM events WHERE doc=? AND ts>=?';
    const r = await env.DB.batch([
      q(`SELECT COUNT(*) dl, COUNT(DISTINCT visitor) app, SUM(ts>=?) auj FROM events WHERE doc=? AND kind='dl'`, today * 86400000 - tz, doc.id),
      q(`SELECT SUM(kind='dl') dl, SUM(kind='vue') vues, SUM(kind='dl' AND src='qr') qr, COUNT(DISTINCT CASE WHEN kind='dl' THEN visitor END) app ${W}`, doc.id, from),
      q(`SELECT CAST((ts+?)/86400000 AS INTEGER) j, COUNT(*) n ${W} AND kind='dl' GROUP BY j`, tz, doc.id, from),
      q(`SELECT country k, COUNT(*) n ${W} AND kind='dl' GROUP BY k ORDER BY n DESC LIMIT 12`, doc.id, from),
      q(`SELECT device k, COUNT(*) n ${W} AND kind='dl' GROUP BY k ORDER BY n DESC`, doc.id, from),
    ]);
    const by = Object.fromEntries(r[2].results.map((x) => [x.j, x.n]));
    return J({ total: r[0].results[0], periode: r[1].results[0], jours: Array.from({ length: days }, (_, i) => { const d = today - days + 1 + i; return { d: new Date(d * 86400000).toISOString().slice(0, 10), n: by[d] || 0 }; }), pays: r[3].results, appareils: r[4].results });
  }
  if (g[2] === 'csv' && m === 'GET') {
    const r = await env.DB.prepare("SELECT ts,src,country,device,visitor FROM events WHERE doc=? AND kind='dl' ORDER BY ts DESC LIMIT 50000").bind(doc.id).all();
    const L = r.results.map((e) => { const d = new Date(e.ts + tz).toISOString(); return [d.slice(0, 10), d.slice(11, 19), e.src === 'qr' ? 'QR code' : 'Lien', e.country, e.device, e.visitor.slice(0, 8)].map(csv).join(';'); });
    return new Response('\ufeff' + ['Date;Heure;Source;Pays;Appareil;Identifiant anonyme', ...L].join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="telechargements-${doc.slug}.csv"` } });
  }
  return J({ e: 'Introuvable.' }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
      const g = url.pathname.match(/^\/([dqt])\/([a-z0-9-]{1,60})\/?$/);
      if (g) return await publicRoute(req, env, ctx, url, g[1], g[2]);
      if (url.pathname === '/') return Response.redirect(url.origin + '/admin', 302);
      return gone(req);
    } catch (e) { console.error(e); return url.pathname.startsWith('/api/') ? J({ e: 'Erreur du serveur. Réessayez.' }, 500) : new Response('Erreur temporaire. Réessayez.', { status: 500 }); }
  },
};
