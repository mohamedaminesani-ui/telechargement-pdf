const $ = (s, r = document) => r.querySelector(s), app = $('#app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (n) => Number(n || 0).toLocaleString('fr-FR'), mo = (n) => (n / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' Mo';
const tz = -new Date().getTimezoneOffset();
const jour = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
let docs = [], nav = 0;

async function api(p, o = {}) {
  let r; try { r = await fetch('/api/' + p, o); } catch { throw Error('Connexion internet interrompue. Réessayez.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && p !== 'connexion') { login(true); throw Error('Reconnectez-vous.'); }
  if (!r.ok) throw Error(j.e || 'Erreur. Réessayez.');
  return j;
}
const json = (method, b) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
function envoyer(method, path, file, bar) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); x.open(method, '/api/' + path); x.setRequestHeader('content-type', 'application/pdf');
    x.upload.onprogress = (e) => { bar.hidden = false; if (e.lengthComputable) bar.value = e.loaded / e.total; };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} bar.hidden = true; x.status < 300 ? ok(j) : ko(Error(j.e || 'Envoi refusé. Réessayez.')); };
    x.onerror = () => { bar.hidden = true; ko(Error('Envoi interrompu. Vérifiez la connexion et réessayez.')); };
    x.send(file);
  });
}
const verif = (f) => { if (!f) throw Error('Choisissez un fichier PDF.'); if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw Error("Ce fichier n'est pas un PDF."); if (f.size > 95 * 1048576) throw Error('Fichier trop lourd (95 Mo maximum).'); };
// exécute une action en bloquant le bouton et en affichant l'erreur éventuelle
async function faire(btn, err, fn) { btn.disabled = true; err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; } }

function login(configure) {
  nav++; $('#out').hidden = true;
  app.innerHTML = `<form class="bloc" style="max-width:440px;margin:6vh auto"><h2>${configure ? 'Connexion' : 'Première ouverture'}</h2>
    <label>${configure ? "Code d'accès" : 'Choisissez votre code (8 caractères minimum)'}<input type="password" name="c" required autocomplete="${configure ? 'current' : 'new'}-password"></label>
    ${configure ? '' : '<p class="petit">Ce code protège vos documents et vos statistiques. Gardez-le bien.</p>'}<button class="btn">${configure ? 'Se connecter' : 'Enregistrer le code'}</button><p class="err" role="alert"></p></form>`;
  const f = $('form'); f.c.focus();
  f.onsubmit = (e) => { e.preventDefault(); faire($('button', f), $('.err', f), async () => { await api('connexion', json('POST', { code: f.c.value })); route(); }); };
}

async function liste() {
  const me = ++nav; docs = await api('docs'); if (me !== nav) return;
  app.innerHTML = `<div class="tete"><h1>Mes PDF</h1><button class="btn" id="new">Ajouter un PDF</button></div><div id="form"></div>` +
    (docs.map((d) => `<button class="doc" data-id="${d.id}"><span><b>${esc(d.title)}</b><span class="petit">${d.active ? mo(d.size) : 'Lien désactivé'} · ajouté le ${new Date(d.created).toLocaleDateString('fr-FR')}</span></span><span class="n"><strong>${nf(d.dl)}</strong>téléchargement${d.dl > 1 ? 's' : ''}</span></button>`).join('') || '');
  app.querySelectorAll('.doc').forEach((b) => (b.onclick = () => (location.hash = b.dataset.id)));
  $('#new').onclick = formulaire; if (!docs.length) formulaire();
}
function formulaire() {
  $('#new').hidden = true;
  $('#form').innerHTML = `<form class="bloc"><h2>Nouveau PDF</h2><label>Fichier PDF<input type="file" name="f" accept="application/pdf,.pdf" required></label>
    <label>Titre affiché<input type="text" name="t" maxlength="120" required></label><label>Description (facultatif)<textarea name="d" rows="2" maxlength="400"></textarea></label>
    <label class="c"><input type="checkbox" name="l" checked>Afficher le logo STIHL sur la page</label><button class="btn">Créer le lien et le QR code</button><progress max="1" value="0" hidden></progress><p class="err" role="alert"></p></form>`;
  const f = $('#form form');
  f.f.onchange = () => { if (!f.t.value && f.f.files[0]) f.t.value = f.f.files[0].name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').slice(0, 120); };
  f.onsubmit = (e) => { e.preventDefault(); faire($('button', f), $('.err', f), async () => {
    const x = f.f.files[0]; verif(x);
    const r = await envoyer('POST', 'docs?' + new URLSearchParams({ titre: f.t.value, descr: f.d.value, logo: +f.l.checked, nom: x.name }), x, $('progress', f));
    location.hash = r.id; }); };
}

function qr(url) { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q; }
function qrCanvas(q, cell) { const n = q.getModuleCount(), c = document.createElement('canvas'); c.width = c.height = (n + 8) * cell; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.width); x.fillStyle = '#000'; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) x.fillRect((j + 4) * cell, (i + 4) * cell, cell, cell); return c; }
function qrSvg(q) { const n = q.getModuleCount(); let p = ''; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) p += `M${j + 4} ${i + 4}h1v1h-1z`; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${p}"/></svg>`; }
function sauver(blob, nom) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

async function detail(id) {
  const me = ++nav; docs = await api('docs'); if (me !== nav) return;
  const d = docs.find((x) => x.id === id); if (!d) { location.hash = ''; return; }
  const lien = `${location.origin}/d/${d.slug}`, q = qr(`${location.origin}/q/${d.slug}`);
  app.innerHTML = `<p style="margin:0 0 14px"><a href="#" style="color:#000">Retour à mes PDF</a></p><div class="tete"><h1>${esc(d.title)}</h1><a class="btn sec" href="/d/${d.slug}" target="_blank" rel="noopener">Voir la page</a></div>
   ${d.active ? '' : '<div class="bloc"><b>Lien désactivé.</b> Les visiteurs ne peuvent plus télécharger ce PDF.</div>'}
   <div class="g2"><section class="bloc"><h2>QR code</h2><div id="qr"></div><div class="act"><button class="btn" id="png">Image PNG</button><button class="btn sec" id="svg">SVG (impression)</button></div></section>
   <section class="bloc"><h2>Lien</h2><div class="lien"><input type="text" readonly value="${lien}" aria-label="Lien de la page"><button class="btn" id="cp">Copier</button></div>
    <form><label>Titre<input type="text" name="t" maxlength="120" required value="${esc(d.title)}"></label><label>Description<textarea name="d" rows="2" maxlength="400">${esc(d.descr)}</textarea></label>
    <label class="c"><input type="checkbox" name="l" ${d.logo ? 'checked' : ''}>Afficher le logo STIHL</label><button class="btn sec">Enregistrer</button><p class="err" role="alert"></p></form></section></div>
   <section class="bloc"><div class="tete"><h2 style="margin:0">Statistiques</h2><select id="per" aria-label="Période"><option value="7">7 jours</option><option value="30" selected>30 jours</option><option value="90">90 jours</option><option value="365">12 mois</option></select></div><div id="st">Chargement…</div>
    <p style="margin:24px 0 0"><a class="btn sec" href="/api/docs/${id}/csv?tz=${tz}">Exporter pour Excel (CSV)</a></p></section>
   <section class="bloc"><h2>Fichier</h2><p style="margin-top:0;overflow-wrap:anywhere">${esc(d.filename)} · ${mo(d.size)}</p><p class="petit">Remplacer le PDF garde le même lien, le même QR code et les statistiques.</p>
    <input type="file" id="rf" accept="application/pdf,.pdf" hidden><div class="act"><button class="btn sec" id="rp">Remplacer le PDF</button><button class="btn sec" id="ac">${d.active ? 'Désactiver le lien' : 'Réactiver le lien'}</button><button class="btn sec" id="rm">Supprimer</button></div><progress max="1" value="0" hidden></progress><p class="err" id="fe" role="alert"></p></section>`;
  const cv = qrCanvas(q, 8); cv.className = 'qr'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'QR code de la page'); $('#qr').append(cv);
  $('#png').onclick = () => qrCanvas(q, 32).toBlob((b) => sauver(b, `QR-${d.slug}.png`));
  $('#svg').onclick = () => sauver(new Blob([qrSvg(q)], { type: 'image/svg+xml' }), `QR-${d.slug}.svg`);
  $('#cp').onclick = async (e) => { const i = $('.lien input'); try { await navigator.clipboard.writeText(lien); } catch { i.select(); document.execCommand('copy'); } e.target.textContent = 'Copié'; setTimeout(() => (e.target.textContent = 'Copier'), 1500); };
  const f = $('form'); f.onsubmit = (e) => { e.preventDefault(); faire($('button', f), $('.err', f), async () => { await api('docs/' + id, json('PATCH', { title: f.t.value, descr: f.d.value, logo: f.l.checked })); await detail(id); }); };
  const fe = $('#fe');
  $('#rp').onclick = () => $('#rf').click();
  $('#rf').onchange = (e) => faire($('#rp'), fe, async () => { const x = e.target.files[0]; if (!x) return; verif(x); await envoyer('PUT', `docs/${id}/fichier?nom=` + encodeURIComponent(x.name), x, $('progress')); await detail(id); });
  $('#ac').onclick = (e) => faire(e.target, fe, async () => { await api('docs/' + id, json('PATCH', { active: !d.active })); await detail(id); });
  $('#rm').onclick = (e) => confirm('Supprimer définitivement ce PDF et ses statistiques ? Le QR code ne fonctionnera plus.') && faire(e.target, fe, async () => { await api('docs/' + id, { method: 'DELETE' }); location.hash = ''; });
  $('#per').onchange = () => stats(id, me); stats(id, me);
}
const pays = (c) => { if (!c || c === 'XX' || c === 'T1') return 'Inconnu'; try { return new Intl.DisplayNames('fr', { type: 'region' }).of(c); } catch { return c; } };
const barres = (l, nom) => { const m = Math.max(1, ...l.map((x) => x.n)); return l.map((x) => `<div class="li"><span>${esc(nom(x.k))}</span><b>${nf(x.n)}</b><i data-w="${(x.n / m) * 100}"></i></div>`).join(''); };
async function stats(id, me) {
  const n = $('#per').value; let s; try { s = await api(`docs/${id}/stats?jours=${n}&tz=${tz}`); } catch (e) { if ($('#st')) $('#st').textContent = e.message; return; }
  if (me !== nav || $('#per').value !== n) return;
  const p = s.periode, dl = p.dl || 0, max = Math.max(1, ...s.jours.map((x) => x.n)), W = 1000, w = W / s.jours.length;
  const k = (v, t) => `<div><strong>${nf(v)}</strong><span>${t}</span></div>`;
  $('#st').innerHTML = `<div class="kpi">${k(s.total.dl, 'téléchargements depuis le début')}${k(s.total.auj, "aujourd'hui")}${k(dl, 'sur la période')}${k(p.app, 'appareils différents sur la période')}${k(p.vues, 'visites de la page sur la période')}${k(p.qr, 'téléchargements par QR code')}${k(dl - (p.qr || 0), 'téléchargements par lien')}${k(s.total.app, 'appareils différents depuis le début')}</div>
   <div id="lu" aria-live="polite">Téléchargements par jour, maximum ${nf(Math.max(...s.jours.map((x) => x.n)))}</div>
   <svg class="graph" viewBox="0 0 ${W} 190" preserveAspectRatio="none" role="img" aria-label="Téléchargements par jour"><line x1="0" x2="${W}" y1="189" y2="189"/>${s.jours.map((x, i) => { const h = (x.n / max) * 180; return `<g data-i="${i}"><rect class="z" x="${i * w}" width="${w}" y="0" height="190"/><rect class="b" x="${i * w + w * 0.1}" width="${w * 0.8}" y="${189 - h}" height="${h}"/></g>`; }).join('')}</svg>
   <div class="axe"><span>${jour(s.jours[0].d)}</span><span>${jour(s.jours.at(-1).d)}</span></div>
   ${dl ? `<div class="deux"><div><h3>Pays</h3>${barres(s.pays, pays)}</div><div><h3>Appareils</h3>${barres(s.appareils, (x) => x)}</div></div>` : '<p>Aucun téléchargement sur cette période.</p>'}`;
  app.querySelectorAll('.li i').forEach((i) => (i.style.width = i.dataset.w + '%'));
  app.querySelectorAll('.graph g').forEach((g) => { const x = s.jours[g.dataset.i]; g.onpointerenter = g.onclick = () => ($('#lu').textContent = `${jour(x.d)} : ${nf(x.n)} téléchargement${x.n > 1 ? 's' : ''}`); });
}
async function route() {
  try { const e = await api('etat'); if (!e.connecte) return login(e.configure); $('#out').hidden = false; const id = +location.hash.slice(1); await (id ? detail(id) : liste()); scrollTo(0, 0); }
  catch (e) { if (!$('form')) app.innerHTML = `<div class="bloc"><p>${esc(e.message)}</p><button class="btn" id="re">Réessayer</button></div>`, $('#re').onclick = route; }
}
$('#out').onclick = async () => { await api('deconnexion', { method: 'POST' }).catch(() => {}); route(); };
addEventListener('hashchange', route); route();
