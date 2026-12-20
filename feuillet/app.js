'use strict';
const $ = (s) => document.querySelector(s);
const el = (t, p, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FILTERS = { magique: 'Magique', doux: 'Doux', nb: 'Noir et blanc', gris: 'Gris', original: 'Original' };

// ---------- Calcul en arrière-plan (worker principal + pool paresseux de 2 workers pour les lots) ----------
function makeWorker() {
  const w = new Worker('worker.js'), waitMap = new Map();
  let seq = 0;
  w.onmessage = ({ data }) => {
    const p = waitMap.get(data.id);
    waitMap.delete(data.id);
    if (p) { if (data.err) p[1](new Error(data.err)); else p[0](data.ok); }
  };
  w.onerror = (e) => { for (const p of waitMap.values()) p[1](new Error(e.message || 'Le calcul a échoué')); waitMap.clear(); };
  return (op, arg, move) => new Promise((ok, ko) => { const id = ++seq; waitMap.set(id, [ok, ko]); w.postMessage({ id, op, arg }, move || []); });
}
const call = makeWorker();
const MAX_WORKERS = Math.min(2, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1));
let poolWorkers = null;
function getPool() {
  if (!poolWorkers) {
    poolWorkers = [call];
    for (let i = 1; i < MAX_WORKERS; i++) poolWorkers.push(makeWorker());
  }
  return poolWorkers;
}

// ---------- Petits outils d'écran ----------
let toastT, toastEnd = null;
// act + undo : ajoute un bouton au message. end : ce qu'on fait si personne n'a appuyé.
function toast(m, act, undo, end) {
  const t = $('#toast'), close = () => { t.hidden = true; const e = toastEnd; toastEnd = null; if (e) e(); };
  clearTimeout(toastT);
  close();
  toastEnd = end || null;
  t.className = act ? 'act' : '';
  t.replaceChildren(el('span', { textContent: m }), ...(act ? [el('button', { textContent: act, onclick: () => { toastEnd = null; clearTimeout(toastT); close(); undo(); } })] : []));
  t.hidden = false;
  toastT = setTimeout(close, act ? 7000 : 3200);
}
const fail = (what) => (e) => {
  console.error(e);
  toast(what + (e && /quota|plein/i.test(e.message + e.name) ? ' La mémoire du téléphone est pleine : supprime des documents.' : ''));
};
const urls = {}; // une liste d'adresses temporaires par écran, libérées à chaque nouvel affichage
const fresh = (k) => { (urls[k] || []).forEach((u) => URL.revokeObjectURL(u)); urls[k] = []; };
const url = (k, b) => { const u = URL.createObjectURL(b); (urls[k] = urls[k] || []).push(u); return u; };

// ---------- Écran de traitement ----------
const ease = (t) => 1 - (1 - t) ** 3, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const Work = {
  on: false,
  open(text, sub) { this.on = true; this.stopped = false; $('#workStop').hidden = true; fresh('work'); const w = $('#work'); w.hidden = false; w.className = 'plainwork'; $('#workImg').removeAttribute('src'); this.poly(''); this.say(text, sub); this.bar(0.04); },
  say(text, sub) { $('#workText').textContent = text; $('#workSub').textContent = sub || ''; },
  bar(v) { $('#workBar i').style.width = Math.round(v * 100) + '%'; },
  poly(p) { $('#workSvg polygon').setAttribute('points', p); },
  async photo(blob) { // la photo s'affiche tout de suite, avant tout calcul
    $('#work').className = ''; this.poly('');
    const im = $('#workImg'); im.src = url('work', blob);
    await im.decode().catch(() => {});
    this.w = im.naturalWidth; this.h = im.naturalHeight;
  },
  async outline(quad) { // le contour part du bord de la photo et vient se poser sur la feuille
    const { w, h } = this, from = WHOLE(); if (!w) return;
    $('#workSvg').setAttribute('viewBox', `0 0 ${w} ${h}`);
    await animate(calm ? 0 : 420, (t) => this.poly(quad.map((p, i) => `${(from[i].x + (p.x - from[i].x) * t) * w},${(from[i].y + (p.y - from[i].y) * t) * h}`).join(' ')));
  },
  async result(blob) { $('#work').className = 'done'; this.poly(''); const im = $('#workImg'); im.src = url('work', blob); await im.decode().catch(() => {}); },
  close() { this.on = false; $('#work').hidden = true; $('#workImg').removeAttribute('src'); fresh('work'); },
};
$('#workStop').onclick = () => { Work.stopped = true; $('#workStop').hidden = true; Work.say('J\u2019arrête après cette photo\u2026'); };
const animate = (ms, f) => new Promise((ok) => {
  if (!ms || document.hidden) { f(1); ok(); return; }
  const t0 = performance.now(), end = setTimeout(() => { f(1); ok(); }, ms + 400);
  const step = (now) => { const t = Math.min(1, Math.max(0, (now - t0) / ms)); f(ease(t)); if (t < 1) requestAnimationFrame(step); else { clearTimeout(end); ok(); } };
  requestAnimationFrame(step);
});

let current = 'home';
function show(name, push = true) {
  if (current === 'camera' && name !== 'camera') stopCamera();
  if (current === 'edit' && name !== 'edit') call('clearCache').catch(() => {});
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name;
  current = name;
  if (push) history.pushState({ name }, '');
  if (name === 'home') renderHome();
  if (name === 'doc') renderDoc();
  if (name === 'view') renderView();
}
// Le bouton retour d'Android remonte d'un écran au lieu de quitter l'app.
history.replaceState({ name: 'home' }, '');
addEventListener('popstate', () => {
  if ($('#sheet').open) { $('#sheet').close(); history.pushState({}, ''); return; }
  if (Work.on) { history.pushState({}, ''); return; }
  if (current === 'edit') show(ed.back, false);
  else if (current === 'view') show('doc', false);
  else if (current === 'camera') { if (shots) { history.pushState({}, ''); askLeave(); } else leaveCamera(false); }
  else if (current === 'doc') { if (doc.draft) { history.pushState({}, ''); askDraft('Enregistrer ce scan ?'); } else show('home', false); }
});

const closeSheet = () => $('#sheet').close();
function sheet(title, ...body) { const d = $('#sheet'); if (d.open) d.close(); const h = el('h2', { textContent: title, tabIndex: -1, autofocus: true }), acts = body.some((b) => b.className === 'acts');
  d.replaceChildren(el('div', { className: 'head' }, h, ...(acts ? [] : [el('button', { textContent: 'Fermer', onclick: closeSheet })])), ...body); d.showModal(); h.focus(); }
$('#sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSheet(); });
const row = (label, sub, f, cls) => el('button', { className: 'row ' + (cls || ''), onclick: () => { closeSheet(); f(); } }, label, ...(sub ? [el('small', { textContent: sub })] : []));
const actions = (no, yes, f) => el('div', { className: 'acts' },
  el('button', { className: 'plain', textContent: no, onclick: closeSheet }),
  el('button', { className: 'main', textContent: yes, onclick: f }));
function ask(title, value, button, f) {
  const i = el('input', { value, maxLength: 80, enterKeyHint: 'done' }), go = () => { closeSheet(); f(i.value.trim()); };
  i.setAttribute('aria-label', title);
  i.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  sheet(title, i, actions('Annuler', button, go));
  i.focus();
  i.select();
}

// ---------- Accueil(title, text, f) => sheet(title, el('p', { textContent: text }), actions('Garder', 'Supprimer', () => { closeSheet(); f(); }));

// ---------- Accueil ----------
let folder = null, homeItems = [], homeHasAny = false;
const dateFr = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const pagesFr = (n) => `${n} page${n > 1 ? 's' : ''}`;
const docsFr = (n) => n ? `${n} document${n > 1 ? 's' : ''}` : '';
const folderNames = (docs) => [...new Set(docs.map((d) => d.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
function chevronSvg() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'chev');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'm9 18 6-6-6-6');
  s.append(p);
  return s;
}
function filterHome() {
  const q = plain($('#search').value.trim());
  let visible = 0;
  for (const item of homeItems) {
    const showItem = (!folder || item.folder === folder) && (!q || item.key.includes(q));
    item.el.hidden = !showItem;
    if (showItem) visible++;
  }
  for (const b of $('#folders').children) b.setAttribute('aria-pressed', (b.dataset.folder || null) === folder);
  const e = $('#empty'), [a, b] = e.querySelectorAll('p');
  e.hidden = visible > 0;
  a.textContent = homeHasAny ? 'Aucun document trouvé' : 'Aucun document pour l\u2019instant';
  b.textContent = homeHasAny ? 'Essaie un autre mot-clé ou change de dossier.' : 'Pose une feuille sur une table et appuie sur Scanner : les bords se détectent tout seuls.';
}
async function renderHome() {
  const all = (await DB.docs()).filter((d) => !d.draft).sort((a, b) => b.updated - a.updated), names = folderNames(all);
  homeHasAny = all.length > 0;
  $('#docCount').textContent = docsFr(all.length);
  if (folder && !names.includes(folder)) folder = null;
  const chip = (t, v) => {
    const b = el('button', { textContent: t, onclick: () => { folder = v; filterHome(); } });
    if (v) b.dataset.folder = v;
    b.setAttribute('aria-pressed', folder === v);
    return b;
  };
  $('#folders').replaceChildren(...(names.length ? [chip('Tout', null), ...names.map((n) => chip(n, n))] : []));
  $('#searchWrap').hidden = !all.length;
  fresh('home');
  homeItems = all.map((d) => {
    const meta = el('span', { className: 'meta' },
      el('small', { textContent: `${pagesFr(d.pages.length)} · ${dateFr(d.updated)}` }),
      ...(d.folder ? [el('span', { className: 'tag', textContent: d.folder })] : []));
    const li = el('li', {}, el('button', { onclick: () => openDoc(d.id) },
      el('span', { className: 'th' }, ...(d.thumb ? [el('img', { src: url('home', d.thumb), alt: '' })] : [])),
      el('span', { className: 'tx' }, el('b', { textContent: d.name }), meta),
      chevronSvg()));
    return { el: li, folder: d.folder || '', key: plain(d.name) };
  });
  $('#docs').replaceChildren(...homeItems.map((it) => it.el));
  filterHome();
}
$('#search').oninput = filterHome;
$('#scan').onclick = () => { target = null; openCamera(); };
$('#import').onclick = () => { target = null; $('#file').click(); };

// ---------- Ajout de pages ----------
let target = null, doc = null, chain = Promise.resolve(), pending = 0, shots = 0; // target : document qui reçoit les pages
const WHOLE = () => [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
// Tout scan commence en brouillon (draft) ; into : document existant qui recevra les pages une fois validées.
const addTo = (d) => (d.draft ? d : Object.assign(newDoc(), { into: d.id, folder: d.folder }));
function newDoc() {
  const when = new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
  return { id: uid(), name: 'Scan du ' + when, folder: folder || '', draft: true, created: Date.now(), updated: Date.now(), pages: [] };
}
// Les pages passent une par une : le téléphone ne sature pas. La même clé de cache évite le double décodage JPEG.
function addPage(blob, view) { // view : { n, total } quand l'écran de traitement est ouvert
  if (!target) target = newDoc();
  const d = target;
  pending++;
  status();
  chain = chain.then(async () => {
    if (view && Work.stopped) return;
    const key = uid();
    const part = (v) => view && Work.bar((view.n + v) / view.total), sub = view && view.total > 1 ? `Photo ${view.n + 1} sur ${view.total}` : '';
    if (view) { Work.say('Je cherche les bords\u2026', sub); part(0.1); await Work.photo(blob); }
    const r = await call('detect', { blob, key }), quad = r.found ? r.quad : WHOLE(), filter = localStorage.filtre || 'magique';
    if (view) { part(0.45); Work.say(r.found ? 'Bords trouvés, je redresse la page\u2026' : 'Bords peu visibles, je garde toute la photo\u2026', sub); await Work.outline(quad); part(0.6); }
    const p = { id: key, src: blob, quad, filter, rot: 0, unsure: !(r.score >= 0.7), ...(await call('process', { blob, key, quad, filter, rot: 0 })) };
    if (view) { part(0.9); Work.say('Page prête', sub); await Work.result(p.out); }
    d.pages.push(p.id);
    if (d.pages.length === 1) d.thumb = p.thumb;
    d.updated = Date.now();
    try { await DB.save(d, p); } catch (e) { d.pages.pop(); throw e; }
    if (view) { part(1); await wait(view.total > 3 ? 120 : 550); } else { fresh('last'); $('#lastImg').src = url('last', p.thumb); $('#lastImg').hidden = false; }
  }).catch(fail('Cette page n\u2019a pas pu être ajoutée.')).finally(() => { pending--; status(); });
  return chain;
}
function status() {
  $('#count').textContent = shots ? String(shots) : '';
  $('#last').classList.toggle('busy', pending > 0);
  $('#camDone').hidden = $('#last').hidden = !shots;
}
async function importFiles(files) {
  const list = files.filter((f) => f.type.startsWith('image/'));
  if (!list.length) return;
  Work.open('J\u2019ouvre la photo\u2026');
  $('#workStop').hidden = list.length < 2;
  if (list.length === 1 || MAX_WORKERS < 2) {
    list.forEach((f, n) => addPage(f, { n, total: list.length }));
    const d = target;
    await chain;
    if (!d.pages.length) { Work.close(); return; }
    await openDoc(d.id, current !== 'doc');
    Work.close();
    const p = list.length === 1 && await DB.page(d.pages[d.pages.length - 1]);
    if (p && p.unsure) { toast('Vérifie les coins, puis valide.'); openEdit(p); }
    return;
  }
  // Import par lot en parallèle sur le pool de workers (ordre des pages préservé).
  if (!target) target = newDoc();
  const d = target, filter = localStorage.filtre || 'magique', pool = getPool();
  const results = new Array(list.length);
  let next = 0, done = 0, savedUntil = 0;
  Work.say('Je traite les photos\u2026', `0 sur ${list.length}`);
  const flushReady = async () => {
    while (savedUntil < results.length && results[savedUntil] !== undefined) {
      const p = results[savedUntil++];
      if (!p) continue;
      d.pages.push(p.id);
      if (d.pages.length === 1) d.thumb = p.thumb;
      d.updated = Date.now();
      try { await DB.save(d, p); } catch (e) { d.pages.pop(); fail('Cette page n\u2019a pas pu être ajoutée.')(e); }
    }
  };
  let flushChain = Promise.resolve();
  await Promise.all(pool.map(async (run) => {
    while (next < list.length && !Work.stopped) {
      const idx = next++, blob = list[idx], key = uid();
      try {
        const r = await run('detect', { blob, key }), quad = r.found ? r.quad : WHOLE();
        if (Work.stopped) { results[idx] = null; break; }
        const res = await run('process', { blob, key, quad, filter, rot: 0 });
        results[idx] = { id: key, src: blob, quad, filter, rot: 0, unsure: !(r.score >= 0.7), ...res };
        done++;
        Work.say('Je traite les photos\u2026', `Photo ${done} sur ${list.length}`);
        Work.bar(done / list.length);
        Work.result(res.out).catch(() => {});
        flushChain = flushChain.then(flushReady);
      } catch (e) {
        results[idx] = null;
        fail('Cette page n\u2019a pas pu être ajoutée.')(e);
      }
    }
    run('clearCache').catch(() => {});
  }));
  await flushChain.then(flushReady);
  if (!d.pages.length) { Work.close(); return; }
  await openDoc(d.id, current !== 'doc');
  Work.close();
}
for (const id of ['#file', '#snap']) $(id).onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; importFiles(f); };

// ---------- Caméra ----------
let stream = null, auto = true, busy = false, loopId = 0;
const video = $('#video'), overlay = $('#overlay');
// Le format photo 4:3 montre plus large que le format vidéo 16:9 : la feuille entière tient mieux.
// Android numérote ses caméras arrière : la plus petite est la principale (mise au point et lampe), la suivante le grand angle.
const backCams = async () => (await navigator.mediaDevices.enumerateDevices().catch(() => []))
  .filter((d) => d.kind === 'videoinput' && /^camera\w* \d+, facing back/i.test(d.label))
  .sort((a, b) => a.label.match(/\d+/)[0] - b.label.match(/\d+/)[0]);
async function getMain() {
  const id = (l) => l.length && l[0].deviceId;
  let main = id(await backCams());
  if (main) { try { return await getStream(main); } catch (e) { if (e.name === 'NotAllowedError') throw e; } }
  const s = await getStream();
  main = id(await backCams()); // les noms n'apparaissent qu'après la première autorisation
  if (!main || main === s.getVideoTracks()[0].getSettings().deviceId) return s;
  s.getTracks().forEach((t) => t.stop());
  return getStream(main).catch(() => getStream());
}
async function getStream(deviceId) {
  const cam = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { exact: 'environment' } }; // « exact » : sinon une taille précise peut faire choisir la caméra avant
  // Android prend la photo à part, en pleine qualité : une vidéo légère suffit pour viser.
  const sizes = [...(IOS ? [[4032, 3024], [2592, 1944]] : []), [1920, 1440], [1600, 1200], [1440, 1080], [1280, 960]].map(([w, h]) => ({ width: { exact: w }, height: { exact: h } }));
  sizes.push({ width: { ideal: 1920 }, height: { ideal: 1440 }, aspectRatio: { ideal: 4 / 3 } }, {}, ...(deviceId ? [] : [{ facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }]));
  let error;
  for (const size of sizes) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...cam, ...size } }); } catch (e) { error = e; if (e.name === 'NotAllowedError') break; }
  }
  throw error;
}
let wideId = null, normalId = null;
let camTry = 0, base = 0; // base : pages déjà là avant d'ouvrir la caméra
async function openCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#snap').click(); return; }
  const turn = ++camTry, from = current;
  shots = 0;
  base = target ? target.pages.length : 0;
  taken = null;
  $('#lastImg').hidden = $('#wide').hidden = $('#torch').hidden = $('#hd').hidden = true;
  show('camera');
  status();
  $('#hint').textContent = 'J\u2019ouvre la caméra\u2026';
  setAuto(true);
  $('#wide').setAttribute('aria-pressed', false);
  let s;
  try { s = await getMain(); } catch (e) {
    console.error(e);
    if (turn !== camTry || current !== 'camera') return;
    show(from);
    const no = e.name === 'NotAllowedError';
    sheet(no ? 'La caméra est bloquée' : 'La caméra ne s\u2019ouvre pas',
      el('p', { textContent: no ? 'Recharge la page, appuie sur Scanner, puis sur « Autoriser ». En attendant, tu peux continuer comme ça :' : 'Une autre app l\u2019utilise peut-être. En attendant, tu peux continuer comme ça :' }),
      row('Prendre une photo', 'Avec l\u2019appareil photo du téléphone', () => $('#snap').click()),
      row('Importer des photos', '', () => $('#file').click()));
    return;
  }
  if (turn !== camTry || current !== 'camera') { s.getTracks().forEach((t) => t.stop()); return; }
  stream = s;
  await startView();
  if (!stream) return;
  // Les noms des caméras ne sont connus qu'une fois l'accès accordé.
  const cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
  const wide = cams.find((d) => /ultra/i.test(d.label) && !/front|avant/i.test(d.label)) || (await backCams())[1];
  normalId = stream ? stream.getVideoTracks()[0].getSettings().deviceId : null;
  wideId = wide && wide.deviceId !== normalId ? wide.deviceId : null;
  $('#wide').hidden = !wideId;
}
async function startView() {
  video.srcObject = stream;
  await video.play().catch(() => {});
  if (!stream) return;
  const track = stream.getVideoTracks()[0], caps = track.getCapabilities ? track.getCapabilities() : {};
  $('#torch').hidden = !caps.torch;
  $('#hd').hidden = Math.min(video.videoWidth, video.videoHeight) > 1400; // image en direct peu détaillée : on propose l'appareil photo du téléphone
  $('#torch').setAttribute('aria-pressed', false);
  liveLoop(++loopId);
  glide(loopId);
}
$('#wide').onclick = async () => {
  const on = $('#wide').getAttribute('aria-pressed') !== 'true', b = $('#wide');
  if (busy) return;
  b.disabled = true;
  stopCamera(); // l'iPhone n'ouvre qu'une caméra à la fois
  try { stream = await getStream(on ? wideId : normalId); b.setAttribute('aria-pressed', on); } catch (e) {
    fail('Cette caméra ne s\u2019ouvre pas.')(e);
    stream = await getMain().catch(() => null);
    b.setAttribute('aria-pressed', false);
  }
  b.disabled = false;
  if (current !== 'camera') { stopCamera(); return; }
  if (stream) await startView(); else leaveCamera();
};
function stopCamera() {
  loopId++;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  overlay.firstElementChild.setAttribute('points', '');
  goal = shown = null;
  hold(0);
}
// Le contour glisse d'une position à l'autre au lieu de sauter.
let goal = null, shown = null;
const hold = (v) => $('#ring').style.setProperty('--p', v);
function glide(id) {
  if (id !== loopId) return;
  if (!goal) {
    if (shown) overlay.firstElementChild.setAttribute('points', '');
    shown = null;
  } else if (!shown || far(shown, goal) > 1e-4) {
    shown = !shown || far(shown, goal) > 0.35 ? goal : shown.map((p, i) => ({ x: p.x + (goal[i].x - p.x) * 0.28, y: p.y + (goal[i].y - p.y) * 0.28 }));
    overlay.firstElementChild.setAttribute('points', shown.map((p) => `${p.x * video.videoWidth},${p.y * video.videoHeight}`).join(' '));
  }
  requestAnimationFrame(() => glide(id));
}
const far = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
let liveSig = null; // empreinte de la feuille visée en ce moment
let grace = 0; // après « Reprendre », on laisse le temps de se replacer
let taken = null; // feuille déjà prise ; gardée quand on change de caméra
async function liveLoop(id) {
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  // charge : temps passé à peu près immobile. Un saut du contour la fait baisser sans tout remettre à zéro.
  let last = null, charge = 0, seen = 0, miss = 0, other = 0, lastVb = '';
  while (id === loopId) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || busy || document.hidden || $('#sheet').open) { last = null; charge = 0; await wait(200); continue; }
    const k = 320 / Math.max(vw, vh), cw = Math.round(vw * k), ch = Math.round(vh * k);
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    x.drawImage(video, 0, 0, cw, ch);
    const t0 = performance.now(), d = x.getImageData(0, 0, cw, ch).data;
    let r;
    try { r = await call('live', { data: d, w: cw, h: ch, taken }, [d.buffer]); } catch { await wait(500); continue; }
    if (id !== loopId) return;
    const now = performance.now();
    const vb = `0 0 ${vw} ${vh}`;
    if (vb !== lastVb) { overlay.setAttribute('viewBox', vb); lastVb = vb; }
    const dt = Math.min(300, now - seen), cut = r.found && r.quad.some((p) => p.x < 0.012 || p.y < 0.012 || p.x > 0.988 || p.y > 0.988);
    seen = now;
    let still = false;
    if (r.found) {
      miss = 0;
      goal = r.quad;
      liveSig = r.sig;
      still = !!last && far(last, r.quad) < 0.06;
      if (still) last = last.map((p, i) => ({ x: p.x + (r.quad[i].x - p.x) * 0.3, y: p.y + (r.quad[i].y - p.y) * 0.3 }));
    } else if (++miss > 4) { last = null; taken = null; goal = null; liveSig = null; }
    // Feuille coupée : on demande de reculer, et on ne la prend que si on insiste (environ 4 s).
    charge = still && now > grace ? charge + (cut ? dt / 4 : dt) : Math.max(0, charge - dt * 1.5);
    if (r.found && !still && !charge) last = r.quad;
    // Contenu différent trois fois de suite : c'est une nouvelle feuille, pas un tremblement.
    if (taken && r.found) { other = r.same < 0.45 ? other + 1 : 0; if (other > 2) { taken = null; other = 0; charge = 0; } }
    const hint = !last ? 'Cherche la feuille\u2026' : cut && !taken ? 'Recule un peu : la feuille est coupée' : taken ? 'Page prise. Passe à la suivante.' : auto ? 'Ne bouge plus\u2026' : 'Feuille trouvée. Appuie sur le bouton.';
    if ($('#hint').textContent !== hint) $('#hint').textContent = hint;
    hold(auto && last && !taken ? Math.min(1, charge / 900) : 0);
    if (auto && still && !taken && charge >= 900) { charge = 0; await shoot(); }
    await wait(Math.max(90, (now - t0) * 0.8)); // laisse souffler le processeur
  }
}
async function shoot() {
  if (busy || !stream) return;
  busy = true;
  try {
    let blob = null;
    if (window.ImageCapture) {
      const vw = video.videoWidth, vh = video.videoHeight;
      try {
        blob = await Promise.race([new ImageCapture(stream.getVideoTracks()[0]).takePhoto({ imageWidth: Math.max(vw, vh), imageHeight: Math.min(vw, vh) }), wait(4000)]);
        // Certains téléphones renvoient une photo plus étroite que l'image visée : elle couperait la feuille.
        const m = blob && await createImageBitmap(blob);
        if (m) { if (m.width < vw * 0.98 || Math.abs(m.width / m.height - vw / vh) > 0.03) blob = null; m.close(); }
      } catch { blob = null; /* on prendra l'image vidéo */ }
    }
    if (!blob) {
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    }
    if (!blob) throw new Error('image vide');
    shots++;
    taken = liveSig; // vaut aussi pour le bouton : la même feuille n'est pas reprise juste après
    const fl = $('#flash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
    if (navigator.vibrate) navigator.vibrate(40);
    addPage(blob);
  } catch (e) { fail('La photo n\u2019a pas pu être prise. Réessaie.')(e); } finally { busy = false; }
}
$('#hd').onclick = () => $('#snap').click();
$('#shoot').onclick = shoot;
// Photo ratée : on la revoit et on la reprend sans quitter la caméra.
$('#last').onclick = async () => {
  await chain;
  const d = target;
  if (current !== 'camera' || !d || d.pages.length <= base) return;
  const id = d.pages[d.pages.length - 1], p = await DB.page(id);
  fresh('peek');
  sheet(`Page ${d.pages.length}`, el('img', { className: 'peek', src: url('peek', p.out), alt: 'Dernière page prise' }),
    el('div', { className: 'acts' },
      el('button', { className: 'plain', textContent: 'Reprendre', onclick: async () => {
        closeSheet();
        d.pages.pop();
        shots--;
        const before = d.pages.length && await DB.page(d.pages[d.pages.length - 1]);
        if (before) await DB.dropPage(d, id); else await DB.dropDoc({ id: d.id, pages: [id] });
        $('#lastImg').hidden = !shots;
        if (shots) { fresh('last'); $('#lastImg').src = url('last', before.thumb); }
        taken = null;
        grace = performance.now() + 2000;
        status();
      } }),
      el('button', { className: 'main', textContent: 'Garder', onclick: closeSheet })));
};
// L'iPhone coupe la caméra quand on change d'app : on la rouvre au retour.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || current !== 'camera' || !stream) return;
  await wait(500);
  if (document.hidden || current !== 'camera' || !stream) return;
  const t = stream.getVideoTracks()[0];
  if (t.readyState === 'live' && !t.muted) { video.play().catch(() => {}); return; }
  const wide = $('#wide').getAttribute('aria-pressed') === 'true';
  stopCamera();
  $('#hint').textContent = 'Je rouvre la caméra\u2026';
  const s = await getStream(wide ? wideId : normalId).catch(() => null);
  if (current !== 'camera') { if (s) s.getTracks().forEach((k) => k.stop()); return; }
  stream = s;
  if (s) startView(); else { toast('La caméra ne répond plus. Rouvre-la.'); leaveCamera(); }
});
const setAuto = (v) => { auto = v; $('#auto').setAttribute('aria-pressed', v); $('#auto').textContent = v ? 'Auto' : 'Manuel'; };
$('#auto').onclick = () => setAuto(!auto);
$('#torch').onclick = async () => {
  const on = $('#torch').getAttribute('aria-pressed') !== 'true';
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); $('#torch').setAttribute('aria-pressed', on); }
  catch { toast('La lampe ne répond pas.'); }
};
async function leaveCamera(push = true) {
  const d = target;
  stopCamera();
  if (shots && d && pending) {
    const total = pending;
    Work.open('Je termine les pages\u2026');
    const tick = setInterval(() => { Work.bar(Math.max(0.06, 1 - pending / total)); Work.say('Je termine les pages\u2026', `Encore ${pagesFr(pending)}`); }, 120);
    await chain;
    clearInterval(tick);
  }
  if (d && d.pages.length) await openDoc(d.id, push); else if (d && d.into) await openDoc(d.into, push); else show('home', push);
  Work.close();
}
$('#camDone').onclick = () => leaveCamera();
$('#camClose').onclick = () => (shots ? askLeave() : leaveCamera());
const askLeave = () => sheet('Garder ce scan ?', el('p', { textContent: `${pagesFr(shots)}, pas encore enregistré.` }), el('div', { className: 'acts' },
  el('button', { className: 'plain', textContent: 'Jeter', onclick: () => { closeSheet(); dropShots(); } }),
  el('button', { className: 'main', textContent: 'Voir les pages', onclick: () => { closeSheet(); leaveCamera(); } })));
// Jette seulement ce qui vient d'être pris ; les pages déjà en attente avant l'ouverture de la caméra restent.
async function dropShots() {
  const d = target, from = base;
  stopCamera();
  if (pending) Work.open('Je jette le scan\u2026');
  await chain;
  const ids = d.pages.splice(from);
  if (d.pages.length) await DB.save(d); else await DB.forget(d);
  await DB.purge(ids);
  shots = 0;
  Work.close();
  await leaveCamera();
  toast('Scan jeté');
}

// ---------- Document ----------
async function openDoc(id, push = true) { doc = await DB.doc(id); $('#pages').replaceChildren(); show(doc ? 'doc' : 'home', push); }
const save = () => { doc.updated = Date.now(); return DB.save(doc); };
const firstThumb = async () => { doc.thumb = (await DB.page(doc.pages[0])).thumb; };
let drawing = 0;
async function renderDoc() {
  const n = ++drawing, pages = await DB.pages(doc.pages);
  if (n !== drawing) return;
  $('#pages').classList.toggle('solo', pages.length === 1);
  const draft = !!doc.draft;
  $('#docBack').hidden = $('#docMore').hidden = $('#export').hidden = draft;
  $('#docDrop').hidden = $('#draftNote').hidden = $('#keep').hidden = !draft;
  $('#docName').disabled = !!doc.into;
  $('#docName').textContent = doc.into ? (pages.length > 1 ? 'Nouvelles pages' : 'Nouvelle page') : doc.name;
  fresh('doc');
  const fullSharp = pages.length <= 8;
  $('#pages').replaceChildren(...pages.map((p, i) => {
    const move = (k) => async () => { doc.pages.splice(i + k, 0, doc.pages.splice(i, 1)[0]); await firstThumb(); await save(); renderDoc(); };
    const L = el('button', { textContent: '\u2039', disabled: !i, onclick: move(-1) });
    const R = el('button', { textContent: '\u203a', disabled: i === pages.length - 1, onclick: move(1) });
    L.setAttribute('aria-label', `Placer la page ${i + 1} avant`);
    R.setAttribute('aria-label', `Placer la page ${i + 1} après`);
    return el('div', { className: 'pg' },
      el('button', { className: 'open', onclick: () => { vi = i; show('view'); } },
        el('img', { src: url('doc', fullSharp ? p.out : p.thumb), alt: `Page ${i + 1}`, decoding: 'async' }),
        el('span', { className: 'num-badge', textContent: String(i + 1) }),
        ...(pages.length === 1 && !p.unsure ? [el('span', { className: 'zoom-hint', textContent: 'Toucher pour agrandir' })] : []),
        ...(p.unsure ? [el('span', { className: 'check', textContent: 'Bords à vérifier' })] : [])),
      ...(pages.length > 1 ? [el('div', { className: 'reorder' }, L, String(i + 1), R)] : []));
  }));
}
// ---------- Page en grand ----------
let vi = 0, vp = [];
const strip = $('#strip');
async function renderView() {
  const d = doc, list = await DB.pages(d.pages);
  if (current !== 'view' || doc !== d) return;
  vp = list;
  vi = Math.min(vi, vp.length - 1);
  fresh('view');
  strip.classList.remove('zoomed', 'loading');
  strip.replaceChildren(...vp.map((p, i) => {
    const s = el('div', { className: 'slide' }, el('img', { alt: `Page ${i + 1}` }));
    let tap = 0;
    s.onclick = (e) => { // deux appuis rapprochés : loupe à l'endroit touché
      if (e.timeStamp - tap > 350) { tap = e.timeStamp; return; }
      tap = 0;
      const r = s.firstChild.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height, on = s.classList.toggle('zoom');
      strip.classList.toggle('zoomed', on);
      if (on) { s.scrollLeft = fx * s.scrollWidth - s.clientWidth / 2; s.scrollTop = fy * s.scrollHeight - s.clientHeight / 2; }
    };
    return s;
  }));
  strip.scrollLeft = vi * strip.clientWidth;
  settle();
}
// Seules la page visible et ses voisines sont chargées en pleine taille.
function settle() {
  const p = vp[vi];
  if (!p) return;
  $('#viewTitle').textContent = `Page ${vi + 1} sur ${vp.length}`;
  [...strip.children].forEach((s, i) => {
    const want = Math.abs(i - vi) < 2 ? 'out' : 'thumb', im = s.firstChild;
    if (im.dataset.k !== want) { im.dataset.k = want; im.src = url('view', vp[i][want]); }
  });
  if (p.unsure) { p.unsure = false; DB.save(doc, p); toast('Vérifie les bords. Touche Recadrer pour les corriger.'); }
}
strip.onscroll = () => {
  if (current !== 'view' || !strip.clientWidth) return;
  const i = Math.round(strip.scrollLeft / strip.clientWidth);
  if (i !== vi && vp[i]) { vi = i; settle(); }
};
strip.onkeydown = (e) => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (k) { e.preventDefault(); strip.scrollBy({ left: k * strip.clientWidth, behavior: calm ? 'auto' : 'smooth' }); } };
$('#viewBack').onclick = () => show('doc');
$('#viewCrop').onclick = () => openEdit(vp[vi], 'crop');
$('#viewFilter').onclick = () => openEdit(vp[vi], 'filter');
$('#viewSend').onclick = () => send([file(vp[vi].out, `${doc.name} ${vi + 1}.jpg`, 'image/jpeg')], { title: 'Envoyer cette page' });
$('#viewRotate').onclick = async () => {
  const b = $('#viewRotate'), p = vp[vi], d = doc, rot = (p.rot + 1) % 4;
  b.disabled = true;
  strip.classList.add('loading');
  try {
    Object.assign(p, { rot }, await call('rotateFast', { blob: p.out, turns: 1 }));
    if (d.pages[0] === p.id) d.thumb = p.thumb;
    d.updated = Date.now();
    await DB.save(d, p);
    const s = strip.children[vp.indexOf(p)];
    if (current === 'view' && s) s.firstChild.src = url('view', p.out);
  } catch (e) { fail('La page n\u2019a pas pu être pivotée.')(e); } finally { b.disabled = false; strip.classList.remove('loading'); }
};
$('#viewDelete').onclick = async () => {
  if (doc.pages.length === 1) { removeDoc(); return; }
  const id = vp[vi].id, at = vi, docId = doc.id;
  doc.pages.splice(at, 1);
  if (!at) await firstThumb();
  await save();
  renderView();
  toast('Page supprimée', 'Annuler', async () => {
    const d = doc && doc.id === docId ? doc : await DB.doc(docId);
    if (!d) return;
    d.pages.splice(at, 0, id);
    d.thumb = (await DB.page(d.pages[0])).thumb;
    await DB.save(d);
    vi = at;
    if (doc === d && current === 'view') renderView();
    if (doc === d && current === 'doc') renderDoc();
  }, () => DB.purge([id]).catch(console.error));
};
async function removeDoc() {
  const d = doc;
  await DB.forget(d);
  if (d.draft) target = null;
  if (d.into) await openDoc(d.into); else show('home');
  toast(d.draft ? 'Scan jeté' : 'Document supprimé', 'Annuler', async () => { await DB.save(d); if (d.draft) openDoc(d.id, current !== 'doc'); else if (current === 'home') renderHome(); }, () => DB.purge(d.pages).catch(console.error));
}
$('#docBack').onclick = () => show('home');
async function keepDraft() {
  const d = doc, n = d.pages.length, dest = d.into && await DB.doc(d.into);
  target = null;
  if (dest) {
    dest.pages.push(...d.pages);
    dest.updated = Date.now();
    await DB.merge(dest, d);
    await openDoc(dest.id, false);
    toast(n > 1 ? `${n} pages ajoutées` : 'Page ajoutée');
    return;
  }
  delete d.draft;
  delete d.into;
  await save();
  renderDoc();
  toast('Document enregistré');
}
const keep = () => keepDraft().catch(fail('Le scan n\u2019a pas pu être enregistré.'));
$('#keep').onclick = keep;
$('#docDrop').onclick = () => removeDoc();
const askDraft = (title) => sheet(title, el('p', { textContent: `${pagesFr(doc.pages.length)}, pas encore enregistré.` }), el('div', { className: 'acts' },
  el('button', { className: 'plain', textContent: 'Jeter', onclick: () => { closeSheet(); removeDoc(); } }),
  el('button', { className: 'main', textContent: 'Enregistrer', onclick: () => { closeSheet(); keep(); } })));
$('#addPage').onclick = () => sheet('Ajouter des pages',
  row('Scanner', '', () => { target = addTo(doc); openCamera(); }),
  row('Importer des photos', '', () => { target = addTo(doc); $('#file').click(); }));
const rename = () => ask('Nom du document', doc.name, 'Renommer', async (v) => { if (v) { doc.name = v; await save(); renderDoc(); } });
$('#docName').onclick = rename;
async function chooseFolder() {
  const set = async (v) => { doc.folder = v; await save(); toast(v ? `Rangé dans ${v}` : 'Sorti du dossier'); };
  sheet('Ranger dans un dossier', ...folderNames(await DB.docs()).map((n) => row(n, '', () => set(n))),
    row('Nouveau dossier', '', () => ask('Nom du dossier', '', 'Ranger', (v) => v && set(v))),
    ...(doc.folder ? [row('Sortir du dossier', '', () => set(''))] : []));
}
$('#docMore').onclick = () => sheet(doc.name,
  row('Renommer', '', rename),
  row('Ranger dans un dossier', doc.folder ? `Dossier actuel : ${doc.folder}` : 'Aucun dossier', chooseFolder),
  row('Supprimer le document', pagesFr(doc.pages.length), removeDoc, 'danger'));

// ---------- Envoi ----------
const file = (b, name, type) => new File(Array.isArray(b) ? b : [b], name.replace(/[\\/:*?"<>|]/g, '-'), { type });
function download(files) {
  files.forEach((f, i) => setTimeout(() => {
    // Type neutre : sinon Safari affiche le PDF au lieu de l'enregistrer.
    const u = URL.createObjectURL(new Blob([f], { type: 'application/octet-stream' })), a = el('a', { href: u, download: f.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }, i * 400));
  if (IOS) sheet('Termine dans Safari', el('p', { textContent: 'Appuie sur « Télécharger » dans la fenêtre de Safari. Tu retrouveras ensuite le fichier dans l\u2019app Fichiers, dossier Téléchargements.' }), el('div', { className: 'acts' }, el('button', { className: 'main', textContent: 'Compris', onclick: closeSheet })));
  else toast(files.length > 1 ? 'Images enregistrées' : 'Fichier enregistré');
}
// Le partage exige un appui récent : le fichier est donc prêt avant d'afficher les boutons.
// Le nom se change ici, juste avant l'envoi ; il devient aussi celui du document.
function send(files, { title = 'Fichier prêt', format } = {}) {
  const size = (files.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1).replace('.', ','), d = doc;
  const name = format && el('input', { id: 'fileName', value: d.name, maxLength: 80, enterKeyHint: 'done', autocomplete: 'off' });
  if (name) name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
  const ready = () => {
    const v = name && name.value.trim();
    if (!v || v === d.name) return files;
    const old = d.name.replace(/[\\/:*?"<>|]/g, '-');
    d.name = v;
    DB.save(d).then(() => { if (current === 'doc' && doc === d) $('#docName').textContent = v; }).catch(console.error);
    return files.map((f) => file(f, v + f.name.slice(old.length), f.type));
  };
  const share = () => { const f = ready(); navigator.share({ files: f }).catch((e) => { if (e.name !== 'AbortError') fail('L\u2019envoi n\u2019a pas marché. Enregistre le fichier à la place.')(e); }); };
  const can = navigator.canShare && navigator.canShare({ files }), keep = () => download(ready());
  const big = (t, f) => el('button', { className: 'main big', textContent: t, onclick: () => { closeSheet(); f(); } });
  sheet(title, ...(name ? [el('label', { htmlFor: 'fileName', textContent: 'Nom du fichier' }), name] : []),
    el('p', { textContent: `${files.length > 1 ? files.length + ' images' : pagesFr(format ? d.pages.length : 1)}, ${size} Mo` }),
    ...(can ? [big('Envoyer', share), row('Enregistrer sur le téléphone', 'Dans les téléchargements', keep)] : [big('Enregistrer sur le téléphone', keep)]),
    ...(format ? [row('Changer de format', 'Actuel : ' + format, () => { ready(); chooseFormat(); })] : []));
}
async function buildPdf(layout) {
  const pages = await DB.pages(doc.pages), im = [];
  for (const p of pages) {
    if (Work.on) Work.bar((im.length + 0.5) / pages.length);
    im.push({ bytes: new Uint8Array(await p.out.arrayBuffer()), w: p.w, h: p.h });
  }
  return [file(makePdf(im, { title: doc.name, layout }), doc.name + '.pdf', 'application/pdf')];
}
async function buildImages() {
  const pages = await DB.pages(doc.pages);
  return pages.map((p, i) => file(p.out, `${doc.name} ${i + 1}.jpg`, 'image/jpeg'));
}
// Le PDF A4 part tout de suite ; les autres formats restent à un appui. Le choix est retenu par document.
const FORMATS = {
  a4: ['PDF au format A4', 'Pour imprimer ou envoyer un dossier', () => buildPdf('a4')],
  image: ['PDF à la taille des pages', 'Sans marge : tickets, reçus, photos', () => buildPdf('image')],
  carte: ['Carte recto verso', 'Deux pages sur une feuille A4, à la taille réelle', () => buildPdf('carte')],
  images: ['Images', 'Une image par page', () => buildImages()],
};
async function exportDoc() {
  const [label, , build] = FORMATS[doc.format] || FORMATS.a4;
  Work.open('Je prépare le fichier\u2026', pagesFr(doc.pages.length));
  try { const o = await build(); Work.bar(1); await wait(200); Work.close(); send(o, { format: label }); }
  catch (e) { Work.close(); fail('Le fichier n\u2019a pas pu être créé.')(e); }
}
const chooseFormat = () => sheet('Choisir le format', ...Object.entries(FORMATS).map(([k, [label, sub]]) => row(label, sub, async () => { doc.format = k; await DB.save(doc); exportDoc(); })));
$('#export').onclick = exportDoc;

// ---------- Réglage d'une page ----------
let ed = null, drag = null;
const crop = $('#crop'), NS = 'http://www.w3.org/2000/svg', c01 = (v) => Math.min(1.08, Math.max(-0.08, v));
const snap01 = (v) => (Math.abs(v) < 0.018 ? 0 : Math.abs(v - 1) < 0.018 ? 1 : v);
const updateRotLabel = () => {
  const deg = ((ed.rot || 0) % 4) * 90;
  $('#editRotTxt').textContent = deg ? `Pivoter (${deg}°)` : 'Pivoter';
};
async function openEdit(p, mode = 'crop') {
  fresh('edit');
  const srcBlob = p.src || await DB.source(p.id);
  if (!srcBlob) { fail('La photo d\u2019origine n\u2019a pas pu être ouverte.')(new Error('missing src')); return; }
  const origQuad = p.quad.map((q) => ({ ...q }));
  const e = ed = { p, srcBlob, origQuad, quad: p.quad.map((q) => ({ ...q })), filter: p.filter, rot: p.rot, mode, turn: 0, all: false, back: current === 'view' ? 'view' : 'doc', src: url('edit', srcBlob), ui: null };
  $('#filters').replaceChildren();
  // Dimensions lues à part : l'image affichée change ensuite avec l'aperçu.
  e.full = el('img', { src: e.src });
  show('edit');
  try { await e.full.decode(); } catch (x) { fail('La photo d\u2019origine n\u2019a pas pu être ouverte.')(x); show(e.back); return; }
  if (ed !== e) return;
  e.w = e.full.naturalWidth;
  e.h = e.full.naturalHeight;
  $('#allPages').setAttribute('aria-pressed', false);
  updateRotLabel();
  setMode(mode);
}
function setMode(m) {
  const isCrop = m === 'crop';
  ed.mode = m;
  $('#tabCrop').setAttribute('aria-pressed', isCrop);
  $('#tabFilter').setAttribute('aria-pressed', !isCrop);
  crop.style.display = isCrop ? '' : 'none';
  $('#cropTools').hidden = !isCrop;
  $('#filters').hidden = isCrop;
  $('#allPages').hidden = isCrop || doc.pages.length < 2;
  if (isCrop) { $('#editImg').src = ed.src; initCrop(); drawCrop(); } else { filterStrip(); preview(); }
}
// Les poignées SVG (4 coins + 4 barres de côtés orientées + grille 3×3) sont créées une seule fois (zéro thrashing au drag).
function initCrop() {
  const { w, h } = ed, r = $('#editStage').getBoundingClientRect();
  ed.u = Math.max(w / (r.width || 1), h / (r.height || 1));
  crop.setAttribute('viewBox', `0 0 ${w} ${h}`);
  if (!ed.ui) {
    crop.querySelectorAll('circle, line.edge-out, line.edge-in').forEach((n) => n.remove());
    const grid = $('#cropGrid');
    grid.replaceChildren();
    const gridLines = [];
    for (let i = 0; i < 4; i++) {
      const ln = document.createElementNS(NS, 'line');
      grid.append(ln);
      gridLines.push(ln);
    }
    const edges = [], corners = [];
    for (let i = 0; i < 4; i++) {
      const hit = document.createElementNS(NS, 'circle');
      hit.setAttribute('class', 'hit');
      hit.dataset.i = 'm' + i;
      const out = document.createElementNS(NS, 'line');
      out.setAttribute('class', 'edge-out');
      const inn = document.createElementNS(NS, 'line');
      inn.setAttribute('class', 'edge-in');
      crop.append(hit, out, inn);
      edges.push({ hit, out, inn });
    }
    for (let i = 0; i < 4; i++) {
      const hit = document.createElementNS(NS, 'circle');
      hit.setAttribute('class', 'hit');
      hit.dataset.i = 'c' + i;
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('class', 'dot');
      crop.append(hit, dot);
      corners.push({ hit, dot });
    }
    ed.ui = { gridLines, edges, corners };
  }
  const u = ed.u;
  for (const e of ed.ui.edges) e.hit.setAttribute('r', 28 * u);
  for (const c of ed.ui.corners) { c.hit.setAttribute('r', 30 * u); c.dot.setAttribute('r', 10.5 * u); }
}
function drawCrop() {
  const { w, h, quad, ui, u } = ed;
  if (!ui) initCrop();
  const pts = quad.map((p) => [p.x * w, p.y * h]);
  crop.querySelector('polygon').setAttribute('points', pts.join(' '));
  $('#shade').setAttribute('d', `M0 0H${w}V${h}H0ZM${pts.join('L')}Z`);
  // Grille 3×3 en perspective (visible pendant le drag)
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const gLines = [
    [lerp(pts[0], pts[3], 1 / 3), lerp(pts[1], pts[2], 1 / 3)],
    [lerp(pts[0], pts[3], 2 / 3), lerp(pts[1], pts[2], 2 / 3)],
    [lerp(pts[0], pts[1], 1 / 3), lerp(pts[3], pts[2], 1 / 3)],
    [lerp(pts[0], pts[1], 2 / 3), lerp(pts[3], pts[2], 2 / 3)],
  ];
  gLines.forEach(([a, b], i) => {
    const ln = ed.ui.gridLines[i];
    ln.setAttribute('x1', a[0]); ln.setAttribute('y1', a[1]);
    ln.setAttribute('x2', b[0]); ln.setAttribute('y2', b[1]);
  });
  // Barres d'arêtes orientées parallèlement à chaque bord
  const halfBar = 13 * u;
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) & 3], mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const tx = (dx / L) * Math.min(halfBar, L * 0.22), ty = (dy / L) * Math.min(halfBar, L * 0.22);
    const e = ed.ui.edges[i];
    e.hit.setAttribute('cx', mx); e.hit.setAttribute('cy', my);
    e.out.setAttribute('x1', mx - tx); e.out.setAttribute('y1', my - ty);
    e.out.setAttribute('x2', mx + tx); e.out.setAttribute('y2', my + ty);
    e.inn.setAttribute('x1', mx - tx); e.inn.setAttribute('y1', my - ty);
    e.inn.setAttribute('x2', mx + tx); e.inn.setAttribute('y2', my + ty);
    e.inn.classList.toggle('active', !!(drag && drag.i === 'm' + i));
  }
  for (let i = 0; i < 4; i++) {
    const c = ed.ui.corners[i], p = pts[i];
    c.hit.setAttribute('cx', p[0]); c.hit.setAttribute('cy', p[1]);
    c.dot.setAttribute('cx', p[0]); c.dot.setAttribute('cy', p[1]);
    c.dot.classList.toggle('active', !!(drag && drag.i === 'c' + i));
  }
}
const quadValid = (q) => {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) & 3], c = q[(i + 2) & 3];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.05) return false;
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 1e-4) return false;
  }
  return true;
};
const spot = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(crop.getScreenCTM().inverse()); return { x: p.x / ed.w, y: p.y / ed.h }; };
function nearestHandle(s) {
  const { w, h, quad, u } = ed, maxD = 48 * u;
  let best = null, bestD = maxD;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot((quad[i].x - s.x) * w, (quad[i].y - s.y) * h);
    if (d < bestD) { bestD = d; best = 'c' + i; }
  }
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) & 3];
    const d = Math.hypot(((a.x + b.x) * 0.5 - s.x) * w, ((a.y + b.y) * 0.5 - s.y) * h);
    if (d < bestD) { bestD = d; best = 'm' + i; }
  }
  return best;
}
crop.onpointerdown = (e) => {
  const at = spot(e);
  const i = (e.target.dataset && e.target.dataset.i) || nearestHandle(at);
  if (!i) return;
  e.preventDefault();
  crop.setPointerCapture(e.pointerId);
  crop.classList.add('dragging');
  drag = { i, at, q: ed.quad.map((p) => ({ ...p })), snapped: false };
  drawCrop();
};
crop.onpointermove = (e) => {
  if (!drag) return;
  const s = spot(e), dx = s.x - drag.at.x, dy = s.y - drag.at.y, k = +drag.i[1], isCorner = drag.i[0] === 'c';
  const ids = isCorner ? [k] : [k, (k + 1) & 3];
  let didSnap = false;
  const q = drag.q.map((p, i) => {
    if (!ids.includes(i)) return { ...p };
    let nx = c01(p.x + dx), ny = c01(p.y + dy);
    const sx = snap01(nx), sy = snap01(ny);
    if (sx !== nx || sy !== ny) didSnap = true;
    return { x: sx, y: sy };
  });
  if (!quadValid(q)) return;
  if (didSnap && !drag.snapped && navigator.vibrate) navigator.vibrate(10);
  drag.snapped = didSnap;
  ed.quad = q;
  drawCrop();
  const a = q[ids[0]], b = q[ids[ids.length - 1]];
  loupe({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
};
crop.onpointerup = crop.onpointercancel = () => {
  drag = null;
  crop.classList.remove('dragging');
  $('#loupe').hidden = true;
  if (ed && ed.mode === 'crop') drawCrop();
};
function loupe(p) {
  const c = $('#loupe'), x = c.getContext('2d'), S = c.width, half = S * 0.5, span = 30 * ed.u;
  c.hidden = false;
  c.classList.toggle('right', p.x < 0.5 && p.y < 0.5);
  x.fillStyle = '#050608';
  x.fillRect(0, 0, S, S);
  const px = p.x * ed.w, py = p.y * ed.h;
  x.drawImage(ed.full, px - span, py - span, 2 * span, 2 * span, 0, 0, S, S);
  // Dessine les vrais bords du contour dans la loupe pour aligner au pixel près
  const toL = (pt) => [half + ((pt.x * ed.w - px) / span) * half, half + ((pt.y * ed.h - py) / span) * half];
  x.strokeStyle = '#60A5FA';
  x.lineWidth = 2.5;
  x.beginPath();
  ed.quad.forEach((pt, idx) => { const [lx, ly] = toL(pt); if (!idx) x.moveTo(lx, ly); else x.lineTo(lx, ly); });
  x.closePath();
  x.stroke();
  // Réticule de précision au centre
  x.strokeStyle = 'rgba(255,255,255,0.9)';
  x.lineWidth = 1.5;
  x.beginPath();
  x.moveTo(half, half - 14); x.lineTo(half, half - 4);
  x.moveTo(half, half + 4); x.lineTo(half, half + 14);
  x.moveTo(half - 14, half); x.lineTo(half - 4, half);
  x.moveTo(half + 4, half); x.lineTo(half + 14, half);
  x.stroke();
}
const settings = (max, skipThumb) => ({ blob: ed.srcBlob, key: ed.p.id, quad: ed.quad, filter: ed.filter, rot: ed.rot, max, skipThumb });
async function preview() {
  const e = ed, t = ++e.turn;
  $('#editStage').classList.add('loading');
  try { const r = await call('process', settings(2200, true)); if (ed === e && e.turn === t && e.mode === 'filter') $('#editImg').src = url('edit', r.out); }
  catch (x) { fail('L\u2019aperçu n\u2019a pas pu être calculé.')(x); }
  if (e.turn === t) $('#editStage').classList.remove('loading');
}
async function filterStrip() {
  const e = ed, btns = {};
  $('#filters').replaceChildren(...Object.entries(FILTERS).map(([k, n]) => {
    const b = btns[k] = el('button', { onclick: () => { e.filter = k; Object.values(btns).forEach((z) => z.setAttribute('aria-pressed', z === b)); preview(); } }, el('img', { alt: '' }), n);
    b.setAttribute('aria-pressed', e.filter === k);
    return b;
  }));
  try { const r = await call('previews', { blob: e.srcBlob, key: e.p.id, quad: e.quad, rot: e.rot }); if (ed === e) for (const k in btns) btns[k].firstChild.src = url('edit', r[k]); }
  catch (x) { console.error(x); }
}
$('#tabCrop').onclick = () => setMode('crop');
$('#tabFilter').onclick = () => setMode('filter');
$('#allPages').onclick = () => { ed.all = !ed.all; $('#allPages').setAttribute('aria-pressed', ed.all); };
$('#autoCrop').onclick = async () => {
  const e = ed;
  $('#editStage').classList.add('loading');
  try {
    const r = await call('detect', { blob: e.srcBlob, key: e.p.id });
    if (ed !== e) return;
    if (r.found) { e.quad = r.quad; drawCrop(); } else toast('Contour introuvable. Place les coins à la main.');
  } catch (x) { fail('Contour introuvable. Place les coins à la main.')(x); } finally { if (ed === e) $('#editStage').classList.remove('loading'); }
};
$('#fullCrop').onclick = () => { if (!ed) return; ed.quad = WHOLE(); drawCrop(); };
$('#resetCrop').onclick = () => { if (!ed) return; ed.quad = ed.origQuad.map((q) => ({ ...q })); ed.rot = ed.p.rot; updateRotLabel(); drawCrop(); };
$('#editRotate').onclick = () => { if (!ed) return; ed.rot = ((ed.rot || 0) + 1) % 4; updateRotLabel(); toast(`Rotation : ${(ed.rot % 4) * 90}°`); };
$('#editCancel').onclick = () => show(ed.back);
$('#editSave').onclick = async () => {
  const b = $('#editSave'), e = ed;
  b.disabled = true;
  b.textContent = 'Calcul\u2026';
  try {
    const done = settings(), r = await call('process', done);
    const p = Object.assign(e.p, { quad: done.quad, filter: done.filter, rot: done.rot, unsure: false }, r);
    if (doc.pages[0] === p.id) doc.thumb = p.thumb;
    doc.updated = Date.now();
    await DB.save(doc, p);
    localStorage.filtre = done.filter;
    if (e.all) {
      const others = doc.pages.filter((i) => i !== p.id);
      Work.open('J\u2019applique le filtre\u2026');
      const pool = getPool();
      let next = 0, finished = 0;
      await Promise.all(pool.map(async (run) => {
        while (next < others.length) {
          const id = others[next++];
          const o = await DB.page(id);
          if (o && o.filter !== done.filter) {
            const src = o.src || await DB.source(id);
            if (src) {
              Object.assign(o, { filter: done.filter }, await run('process', { blob: src, key: id, quad: o.quad, filter: done.filter, rot: o.rot }));
              if (doc.pages[0] === id) doc.thumb = o.thumb;
              await DB.save(doc, o);
            }
          }
          finished++;
          Work.say('J\u2019applique le filtre\u2026', `Page ${finished} sur ${others.length}`);
          Work.bar(finished / others.length);
        }
        run('clearCache').catch(() => {});
      }));
    }
    if (ed === e && current === 'edit') show(e.back);
  } catch (x) { fail('La page n\u2019a pas pu être enregistrée.')(x); } finally { if (e.all) Work.close(); b.disabled = false; b.textContent = 'Valider'; }
};
addEventListener('resize', () => { if (current === 'edit' && ed && ed.mode === 'crop' && ed.w) { initCrop(); drawCrop(); } });

// ---------- Démarrage ----------
// Android propose l'installation : on la met à portée de main au lieu de la laisser dans le menu du navigateur.
let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; $('#install').hidden = false; });
addEventListener('appinstalled', () => { installer = null; $('#install').hidden = true; });
$('#install').onclick = async () => { const e = installer; if (!e) return; e.prompt(); const { outcome } = await e.userChoice; installer = null; $('#install').hidden = true; if (outcome === 'accepted') toast('Momo Scan arrive sur ton écran d\u2019accueil'); };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
DB.tidy().catch(console.error);
// Page rechargée ou fermée avant la validation : on demande au lieu de perdre le scan ou de l'enregistrer d'office.
DB.docs().then(async (l) => { const d = l.filter((k) => k.draft).sort((a, b) => b.updated - a.updated)[0]; if (d && current === 'home') { await openDoc(d.id); askDraft('Scan en attente'); } }).catch(console.error);
renderHome().catch(fail('Les documents n\u2019ont pas pu être lus.'));
