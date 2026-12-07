/* ================= UI ================= */
'use strict';

let NET = null, CTX = null, ALT = null;
const CSS = getComputedStyle(document.documentElement);
const C = k => CSS.getPropertyValue(k).trim();
const COL = {};
const PRI_COL = {};
function readColours() {
  Object.assign(COL, {
    p1: C('--p1'), p2: C('--p2'), p3: C('--p3'), good: C('--good'),
    accent: C('--accent'), route: C('--route'), muted: C('--muted'),
    text: C('--text'), crit: C('--crit'), warn: C('--warn'),
  });
  Object.assign(PRI_COL, { P1: COL.p1, P2: COL.p2, P3: COL.p3 });
}

const fmt = s => (s / 60).toFixed(1);
const clock = t => 'day ' + (Math.floor(t / 86400) + 1) + ' · ' +
  String(Math.floor(t / 3600) % 24).padStart(2, '0') + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0');

/* ---------- view: a pannable, zoomable projection ---------- */
function makeView(cv) {
  const v = { cx: 0, cy: 0, scale: 1, cv };
  v.fit = () => {
    let la0 = 9, la1 = -9, lo0 = 9, lo1 = -9;
    for (let i = 0; i < NET.n; i++) {
      const a = NET.lat[i], o = NET.lng[i];
      if (a < la0) la0 = a; if (a > la1) la1 = a;
      if (o < lo0) lo0 = o; if (o > lo1) lo1 = o;
    }
    v.kx = Math.cos((la0 + la1) / 2 * Math.PI / 180);
    v.cx = (lo0 + lo1) / 2; v.cy = (la0 + la1) / 2;
    v.scale = Math.min((cv.width - 24) / ((lo1 - lo0) * v.kx), (cv.height - 24) / (la1 - la0));
    v.minScale = v.scale * 0.9; v.maxScale = v.scale * 14;
  };
  v.project = (lat, lng) => [
    cv.width / 2 + (lng - v.cx) * v.kx * v.scale,
    cv.height / 2 - (lat - v.cy) * v.scale,
  ];
  v.unproject = (x, y) => [
    v.cy - (y - cv.height / 2) / v.scale,
    v.cx + (x - cv.width / 2) / (v.kx * v.scale),
  ];
  return v;
}

/* ---------- base map: every road, drawn once per view state ---------- */
function styleFor(cls, scale, base) {
  const z = Math.min(2.2, Math.max(0.65, scale / base));
  switch (NET.classes[cls]) {
    case 'motorway': return ['#4e769b', 2.8 * z];
    case 'trunk':    return ['#46688a', 2.5 * z];
    case 'primary':  return ['#3e5c7c', 2.1 * z];
    case 'secondary':return ['#35506c', 1.7 * z];
    case 'tertiary': return ['#33506c', 1.3 * z];
    case 'residential': return ['#2a4056', 0.85 * z];
    default: return ['#24374a', 0.7 * z];
  }
}

function drawBase(cv, view, opts = {}) {
  const g = cv.getContext('2d');
  g.fillStyle = '#070c11'; g.fillRect(0, 0, cv.width, cv.height);
  const order = ['track', 'residential', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
  const byClass = new Map();
  for (let k = 0; k < NET.m; k++) {
    if (NET.aRev[k]) continue;                    // draw each street once
    const c = NET.classes[NET.aCls[k]];
    if (!byClass.has(c)) byClass.set(c, []);
    byClass.get(c).push(k);
  }
  const pad = 40;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const cname of order) {
    const list = byClass.get(cname);
    if (!list) continue;
    const [col, wdt] = styleFor(NET.classes.indexOf(cname), view.scale, view.minScale / 0.9);
    g.strokeStyle = col; g.lineWidth = wdt;
    g.beginPath();
    for (const k of list) {
      const geom = NET.geom[NET.aGeom[k]];
      let started = false, prevIn = false;
      for (let i = 0; i + 1 < geom.length; i += 2) {
        const [x, y] = view.project(geom[i + 1], geom[i]);
        const inside = x > -pad && x < cv.width + pad && y > -pad && y < cv.height + pad;
        if (!started) { g.moveTo(x, y); started = true; }
        else if (inside || prevIn) g.lineTo(x, y);
        else g.moveTo(x, y);
        prevIn = inside;
      }
    }
    g.stroke();
  }
  if (opts.labels !== false) drawLabels(g, cv, view, opts);
  return view;
}

function drawLabels(g, cv, view, opts) {
  const placed = [];
  const fits = (x, y, w, h) => {
    if (x < 2 || y < 10 || x + w > cv.width - 2 || y > cv.height - 4) return false;
    for (const p of placed) {
      if (x < p[0] + p[2] + 6 && x + w + 6 > p[0] && y - h < p[1] + 4 && y + 4 > p[1] - p[3]) return false;
    }
    return true;
  };
  /* facilities first — they always get a slot */
  g.font = '600 11px "IBM Plex Mono", monospace';
  for (const f of NET.facilities) {
    const [x, y] = view.project(f.lat, f.lng);
    if (x < -40 || x > cv.width + 40 || y < -40 || y > cv.height + 40) continue;
    g.strokeStyle = '#eef4fa'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(x - 4.5, y); g.lineTo(x + 4.5, y); g.moveTo(x, y - 4.5); g.lineTo(x, y + 4.5); g.stroke();
    const short = f.name.replace(' Teaching Hospital', '').replace(' Govt Hospital', '')
                        .replace(' District Hospital', '').replace(' University Hospital', ' Hosp')
                        .replace(' SDA Hospital', ' SDA').replace('Komfo Anokye', 'KATH');
    const w = g.measureText(short).width;
    if (fits(x + 8, y - 6, w, 10)) { g.fillStyle = '#cfe0ee'; g.fillText(short, x + 8, y - 6); placed.push([x + 8, y - 6, w, 10]); }
  }
  /* then settlements, biggest kinds first */
  const rank = { city: 0, town: 1, suburb: 2, village: 3 };
  const pts = NET.settlements.slice().sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9));
  g.font = '500 10.5px "IBM Plex Mono", monospace';
  g.fillStyle = '#7b8fa3';
  for (const p of pts) {
    const [x, y] = view.project(NET.lat[p.node], NET.lng[p.node]);
    if (x < 0 || x > cv.width || y < 0 || y > cv.height) continue;
    const w = g.measureText(p.name).width;
    if (!fits(x + 5, y + 3, w, 10)) continue;
    g.fillRect(x - 1.3, y - 1.3, 2.6, 2.6);
    g.fillText(p.name, x + 5, y + 3);
    placed.push([x + 5, y + 3, w, 10]);
  }
  g.font = '400 10px "IBM Plex Mono", monospace';
  g.fillStyle = '#4b5d6e'; g.textAlign = 'right';
  g.fillText('© OpenStreetMap contributors (ODbL) · ' + NET.n.toLocaleString('en-US') + ' nodes · ' +
             NET.m.toLocaleString('en-US') + ' directed arcs', cv.width - 12, cv.height - 10);
  g.textAlign = 'left';
}

/* attach wheel-zoom and drag-pan to a canvas, re-rendering the base when idle */
function attachNav(cv, view, redraw) {
  let timer = null;
  const settle = () => { clearTimeout(timer); timer = setTimeout(redraw, 110); };
  cv.style.touchAction = 'none';
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    const px = (e.clientX - r.left) * cv.width / r.width, py = (e.clientY - r.top) * cv.height / r.height;
    const [blat, blng] = view.unproject(px, py);
    const f = Math.exp(-e.deltaY * 0.0014);
    view.scale = Math.min(view.maxScale, Math.max(view.minScale, view.scale * f));
    const [alat, alng] = view.unproject(px, py);
    view.cx += blng - alng; view.cy += blat - alat;
    settle();
  }, { passive: false });
  let drag = null;
  const down = e => { drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }; cv.setPointerCapture(e.pointerId); };
  const move = e => {
    if (!drag) return;
    const r = cv.getBoundingClientRect();
    const dx = (e.clientX - drag.x) * cv.width / r.width, dy = (e.clientY - drag.y) * cv.height / r.height;
    view.cx = drag.cx - dx / (view.kx * view.scale);
    view.cy = drag.cy + dy / view.scale;
    settle();
  };
  const up = e => { drag = null; try { cv.releasePointerCapture(e.pointerId); } catch (_) {} };
  cv.addEventListener('pointerdown', down);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
}

/* ================= live dispatch ================= */
const mapCv = document.getElementById('map');
let baseCv = document.createElement('canvas');
let view, sim, playing = false, speed = 60, simT = 0, rafId = null, lastTs = 0, acc = 0;
const cfg = { lambdaPerHour: 6, fleet: 8, strategy: 'hungarian', divert: true, surge: 1, optPosts: false };
let OPT_POSTS = [];

function rebuildBase() {
  baseCv.width = mapCv.width; baseCv.height = mapCv.height;
  drawBase(baseCv, view);
  drawDispatch();
}
function rebuild() {
  sim = new Sim(CTX, {
    seed: 1000 + Math.floor(Math.random() * 9000),
    lambdaPerHour: cfg.lambdaPerHour, fleet: cfg.fleet, strategy: cfg.strategy,
    divert: cfg.divert, surge: cfg.surge, bases: cfg.optPosts && OPT_POSTS.length ? OPT_POSTS : null,
  });
  simT = 0;
  renderAll();
}
function renderAll() { drawDispatch(); drawTiles(); drawHist(); drawLog(); }

function drawDispatch() {
  if (!sim) return;
  const g = mapCv.getContext('2d');
  g.clearRect(0, 0, mapCv.width, mapCv.height);
  g.drawImage(baseCv, 0, 0);
  const t = sim.t;
  /* standby posts */
  const posts = cfg.optPosts && OPT_POSTS.length ? OPT_POSTS : NET.hospitals;
  g.strokeStyle = COL.accent; g.lineWidth = 1.2; g.globalAlpha = .75;
  for (const nd of posts) {
    const [x, y] = view.project(NET.lat[nd], NET.lng[nd]);
    g.strokeRect(x - 5, y - 5, 10, 10);
  }
  g.globalAlpha = 1;
  /* active routes, drawn along real streets */
  for (const a of sim.amb) {
    if (!a.route || (a.state !== 'enroute' && a.state !== 'transport')) continue;
    const c = a.route.cum, tot = c[c.length - 1] || 1;
    const d = Math.max(0, Math.min(tot, t - a.legStart));
    g.strokeStyle = a.state === 'enroute' ? 'rgba(246,168,35,.75)' : 'rgba(76,194,241,.6)';
    g.lineWidth = a.state === 'enroute' ? 2.2 : 1.7;
    g.beginPath();
    let started = false;
    for (let i = 0; i < a.route.pts.length; i++) {
      if (c[i] < d - 1) continue;
      const [x, y] = view.project(a.route.pts[i][0], a.route.pts[i][1]);
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    }
    g.stroke();
  }
  /* incidents */
  const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 320);
  for (const inc of sim.incidents) {
    if (inc.onSceneAt !== null && t - inc.onSceneAt > 90) continue;
    const [x, y] = view.project(NET.lat[inc.node], NET.lng[inc.node]);
    if (x < -20 || x > mapCv.width + 20 || y < -20 || y > mapCv.height + 20) continue;
    const col = PRI_COL[inc.pri.k];
    if (inc.onSceneAt === null) {
      g.strokeStyle = col; g.globalAlpha = 0.18 + 0.3 * pulse; g.lineWidth = 1.5;
      g.beginPath(); g.arc(x, y, 7 + 9 * pulse, 0, 6.2832); g.stroke();
      g.globalAlpha = 1;
    }
    g.fillStyle = inc.onSceneAt === null ? col : 'rgba(120,140,155,.55)';
    g.beginPath(); g.arc(x, y, inc.pri.k === 'P1' ? 4.6 : 3.6, 0, 6.2832); g.fill();
  }
  /* ambulances */
  const AMB = { idle: COL.good, enroute: COL.accent, onscene: '#ffffff',
                transport: COL.route, handover: '#7d93a7', returning: '#59829e' };
  for (const a of sim.amb) {
    const [lat, lng] = sim.posOf(a);
    const [x, y] = view.project(lat, lng);
    g.fillStyle = AMB[a.state];
    g.beginPath(); g.roundRect(x - 4.5, y - 4.5, 9, 9, 2); g.fill();
    if (a.state !== 'idle') {
      g.strokeStyle = AMB[a.state]; g.globalAlpha = .4; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, 8, 0, 6.2832); g.stroke(); g.globalAlpha = 1;
    }
    g.fillStyle = '#071019'; g.font = '600 7.5px "IBM Plex Mono", monospace'; g.textAlign = 'center';
    g.fillText(String(a.id), x, y + 2.7);
    g.textAlign = 'left';
  }
  document.getElementById('s-clock').textContent = clock(t);
}

function drawTiles() {
  const s = sim.stats();
  const busy = sim.amb.filter(a => a.state !== 'idle').length;
  const tgt = s.onTarget * 100;
  const band = (v, a, b) => v <= a ? 'ok' : v <= b ? 'warn' : 'bad';
  const tiles = [
    ['mean response', s.served ? fmt(s.mean) : '—', 'min', s.served ? band(s.mean, 540, 900) : ''],
    ['90th percentile', s.served ? fmt(s.p90) : '—', 'min', s.served ? band(s.p90, 900, 1500) : ''],
    ['reached ≤ 8 min', s.served ? tgt.toFixed(0) : '—', '%', s.served ? (tgt >= 40 ? 'ok' : tgt >= 22 ? 'warn' : 'bad') : ''],
    ['P1 mean response', s.byPri.P1.n ? fmt(s.byPri.P1.mean) : '—', 'min', s.byPri.P1.n ? band(s.byPri.P1.mean, 540, 900) : ''],
    ['calls waiting', String(s.waiting), '', s.waiting === 0 ? 'ok' : s.waiting < 3 ? 'warn' : 'bad'],
    ['units committed', busy + ' / ' + sim.amb.length, '', busy < sim.amb.length ? '' : 'bad'],
  ];
  document.getElementById('tiles').innerHTML = tiles.map(([k, v, u, c]) =>
    '<div class="tile ' + c + '"><div class="k">' + k + '</div><div class="v">' + v +
    (u ? '<span class="u">' + u + '</span>' : '') + '</div></div>').join('');
}

function drawHist() {
  const cv = document.getElementById('hist'), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const W = cv.width, H = cv.height, pad = { l: 54, r: 14, t: 16, b: 42 };
  const bins = new Array(16).fill(0);
  for (const r of sim.responses) bins[Math.min(15, Math.floor(r.rt / 120))]++;
  const max = Math.max(1, ...bins);
  const bw = (W - pad.l - pad.r) / bins.length;
  g.strokeStyle = '#22313f'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(pad.l, H - pad.b + .5); g.lineTo(W - pad.r, H - pad.b + .5); g.stroke();
  const tx = pad.l + 4 * bw;
  g.setLineDash([5, 5]); g.lineWidth = 1.6; g.strokeStyle = COL.good; g.globalAlpha = .85;
  g.beginPath(); g.moveTo(tx, pad.t); g.lineTo(tx, H - pad.b); g.stroke();
  g.setLineDash([]); g.globalAlpha = 1;
  bins.forEach((v, i) => {
    const h = (H - pad.t - pad.b) * v / max;
    g.fillStyle = i < 4 ? COL.good : i < 8 ? COL.warn : COL.crit;
    g.globalAlpha = v ? .85 : .25;
    g.fillRect(pad.l + i * bw + 1, H - pad.b - h, bw - 2, Math.max(v ? 2 : 1, h));
  });
  g.globalAlpha = 1;
  g.fillStyle = '#6f8396'; g.font = '400 18px "IBM Plex Mono", monospace'; g.textAlign = 'center';
  for (const i of [0, 4, 8, 12, 15]) g.fillText(i === 15 ? '30+' : String(i * 2), pad.l + i * bw + bw / 2, H - 14);
  g.fillText('minutes to reach the patient', W / 2, H - 2);
  g.textAlign = 'right';
  g.fillText(String(max), pad.l - 9, pad.t + 16);
  g.fillText('0', pad.l - 9, H - pad.b);
  /* target marker, kept clear of the bars */
  g.strokeStyle = COL.good; g.setLineDash([5, 5]); g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(W - pad.r - 128, pad.t + 9); g.lineTo(W - pad.r - 108, pad.t + 9); g.stroke();
  g.setLineDash([]);
  g.fillStyle = COL.good; g.font = '500 17px "IBM Plex Mono", monospace';
  g.fillText('8 min target', W - pad.r, pad.t + 15);
  g.textAlign = 'left';
}

function drawLog() {
  const rows = sim.log.slice(-60).reverse().map(l => {
    const k = l.mci ? 'p1' : /on scene/.test(l.m) ? 'ok' : /P1/.test(l.m) ? 'p1' : '';
    return '<div class="' + k + '"><span class="t">' + clock(l.t).slice(6) + '</span>  <b>' + l.m + '</b></div>';
  });
  document.getElementById('log').innerHTML = rows.join('') || '<div>Waiting for the first call.</div>';
}

function tick(ts) {
  const dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
  simT += dt * speed;
  sim.stepTo(simT);
  drawDispatch();
  acc += dt;
  if (acc > 0.3) { acc = 0; drawTiles(); drawHist(); drawLog(); }
  if (playing) rafId = requestAnimationFrame(tick);
}

/* optimised standby posts, from bench/siting.js on this network */
const OPT_POST_NODES = [12952, 24334, 64, 21342, 12541, 3891, 30773, 21168];
const OPT_POST_NAMES = ['Kumasi (centre)', 'Aboabo', 'Dakodwom', 'Pankrono', 'Tanoso', 'Gyinyase', 'Amoam Achiase', 'Breman'];

/* ---------- controls ---------- */
function slider(id, label, min, max, step, val, unit, hint) {
  return '<div class="ctl"><label for="' + id + '"><span>' + label + '</span><b id="' + id +
    '-v">' + val + unit + '</b></label><input type="range" id="' + id + '" min="' + min + '" max="' + max +
    '" step="' + step + '" value="' + val + '">' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div>';
}
function buildControls() {
  document.getElementById('controls').innerHTML =
    slider('c-lam', 'Call rate', 1, 10, 0.5, 6, ' /hour', 'Eight units start to saturate past about 8 calls an hour.') +
    slider('c-fleet', 'Ambulances', 3, 16, 1, 8, ' units', '') +
    slider('c-surge', 'Traffic', 1, 2, 0.1, 1, '×', 'Multiplies every street travel time. 1.6× is a Kumasi weekday peak.') +
    '<div class="ctl"><label><span>Assignment rule</span></label><div class="seg pickrow" id="c-strategy" role="group">' +
    '<button data-v="hungarian" aria-pressed="true">Optimal</button><button data-v="greedy" aria-pressed="false">Greedy nearest</button><button data-v="fcfs" aria-pressed="false">Arrival order</button></div>' +
    '<div class="hint">Optimal solves the full assignment problem. It only differs from greedy when several calls are open at once.</div></div>' +
    '<div class="ctl"><label><span>Standby posts</span></label><div class="seg pickrow" id="c-posts" role="group">' +
    '<button data-v="0" aria-pressed="true">At hospitals</button><button data-v="1" aria-pressed="false">Optimised</button></div>' +
    '<div class="hint">Optimised posts come from the p-median solution on this network: ' + OPT_POST_NAMES.join(', ') + '.</div></div>' +
    '<div class="ctl"><label for="c-divert"><span>Divert units returning to base</span></label>' +
    '<div class="pickrow"><button class="btn" id="c-divert" aria-pressed="true">On</button></div>' +
    '<div class="hint">Worth 18% of mean response on real geometry — the single largest dispatch-rule effect measured here.</div></div>';

  const bindSlider = (id, key, unit, f, live) => {
    const el = document.getElementById(id), out = document.getElementById(id + '-v');
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      cfg[key] = v; out.textContent = (f ? f(v) : v) + unit;
      if (live && sim) sim.o[key] = v; else rebuild();
    });
  };
  bindSlider('c-lam', 'lambdaPerHour', ' /hour', null, true);
  bindSlider('c-fleet', 'fleet', ' units', null, false);
  bindSlider('c-surge', 'surge', '×', v => v.toFixed(1), true);
  bindSeg('c-strategy', v => { cfg.strategy = v; if (sim) sim.o.strategy = v; });
  bindSeg('c-posts', v => { cfg.optPosts = v === '1'; rebuild(); });
  document.getElementById('c-divert').addEventListener('click', e => {
    cfg.divert = !cfg.divert;
    e.target.setAttribute('aria-pressed', String(cfg.divert));
    e.target.textContent = cfg.divert ? 'On' : 'Off';
    if (sim) sim.o.divert = cfg.divert;
  });
}
function bindSeg(id, fn) {
  const box = document.getElementById(id);
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    [...box.children].forEach(c => c.setAttribute('aria-pressed', String(c === b)));
    fn(b.dataset.v);
  });
}

/* ================= routing lab ================= */
const rCv = document.getElementById('rmap');
let rBase = document.createElement('canvas'), rView, rs, rg;

function rebuildRBase() {
  rBase.width = rCv.width; rBase.height = rCv.height;
  drawBase(rBase, rView, { labels: true });
  runRouting(true);
}
function runRouting(redrawOnly) {
  const hAlt = (u, t) => altH(ALT, u, t);
  const t = n => { const a = performance.now(); let r; for (let i = 0; i < 6; i++) r = n(); return [r, (performance.now() - a) / 6]; };
  const [dj, tdj] = t(() => astarH(NET, rs, rg, null, 1, 1, true));
  const [ag, tag] = t(() => astarH(NET, rs, rg, NET.h, 1, 1, true));
  const [bd, tbd] = t(() => biDijkstra(NET, rs, rg));
  const [al, tal] = t(() => astarH(NET, rs, rg, hAlt, 1, 1, true));
  const rows = [['Dijkstra', dj.expanded, tdj, dj.cost], ['A* great-circle', ag.expanded, tag, ag.cost],
                ['Bidirectional Dijkstra', bd.expanded, tbd, bd.cost], ['ALT A*, 12 landmarks', al.expanded, tal, al.cost]];
  const best = Math.min(...rows.map(r => r[1]));
  document.getElementById('rtable').innerHTML =
    '<table class="data"><thead><tr><th>algorithm</th><th>settled</th><th>ms</th><th>min</th></tr></thead><tbody>' +
    rows.map(([n, e, ms, c]) => '<tr><td>' + n + '</td><td' + (e === best ? ' class="hi"' : '') + '>' +
      e.toLocaleString('en-US') + '</td><td>' + ms.toFixed(2) + '</td><td>' + fmt(c) + '</td></tr>').join('') +
    '</tbody></table>';
  document.getElementById('rnote').innerHTML = '<p><b>' + placeLabel(rs) + '</b> to <b>' + placeLabel(rg) +
    '</b> — ' + fmt(al.cost) + ' min by the fastest route. Every algorithm returns the same travel time; they differ only in how much of Kumasi they examine to find it. ALT settled <b>' +
    (dj.expanded / Math.max(1, al.expanded)).toFixed(1) + '×</b> fewer nodes than Dijkstra on this query.</p>';

  const g = rCv.getContext('2d');
  g.clearRect(0, 0, rCv.width, rCv.height); g.drawImage(rBase, 0, 0);
  const dot = (set, col, r, alpha) => {
    g.fillStyle = col; g.globalAlpha = alpha;
    for (const u of set) {
      const [x, y] = rView.project(NET.lat[u], NET.lng[u]);
      if (x < 0 || x > rCv.width || y < 0 || y > rCv.height) continue;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    g.globalAlpha = 1;
  };
  dot(dj.order, '#2f5572', 1.5, .85);
  dot(al.order, '#4ea8cc', 1.4, .8);
  const arcs = arcsFrom(NET, al.prev, rs, rg) || [];
  const drawPath = (col, wid) => {
    g.strokeStyle = col; g.lineWidth = wid; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    let started = false;
    for (const k of arcs) for (const p of arcPoints(NET, k)) {
      const [x, y] = rView.project(p[0], p[1]);
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    }
    g.stroke();
  };
  drawPath('rgba(8,14,20,.85)', 6.5);
  drawPath('#ffffff', 3.2);
  for (const [u, lab] of [[rs, 'A'], [rg, 'B']]) {
    const [x, y] = rView.project(NET.lat[u], NET.lng[u]);
    g.fillStyle = COL.accent; g.beginPath(); g.arc(x, y, 6, 0, 6.2832); g.fill();
    g.fillStyle = '#0a1016'; g.font = '600 9px "IBM Plex Mono", monospace'; g.textAlign = 'center';
    g.fillText(lab, x, y + 3); g.textAlign = 'left';
  }
  g.font = '500 11px "IBM Plex Mono", monospace';
  g.fillStyle = '#9fb3c6'; g.fillText('dark: nodes Dijkstra settled (' + dj.expanded.toLocaleString('en-US') + ')', 22, 26);
  g.fillStyle = '#4ea8cc'; g.fillText('light: nodes ALT A* settled (' + al.expanded.toLocaleString('en-US') + ')', 22, 43);
  g.fillStyle = '#ffffff'; g.fillText('white: the fastest route both of them return', 22, 60);
}
function placeLabel(node) {
  let best = '', bd = Infinity;
  for (const f of NET.facilities) {
    const d = haversine(NET.lat[node], NET.lng[node], f.lat, f.lng);
    if (d < bd) { bd = d; best = f.name; }
  }
  for (const p of NET.settlements) {
    const d = haversine(NET.lat[node], NET.lng[node], NET.lat[p.node], NET.lng[p.node]);
    if (d < bd) { bd = d; best = p.name; }
  }
  return best || ('node ' + node);
}

/* ================= blood allocation ================= */
const bCv = document.getElementById('bmap');
let bStock = {}, bStock0 = {}, bReqs = [], bScarce = 1;
function newStock(f) {
  const base = { 'O+': 58, 'O-': 6, 'A+': 22, 'A-': 3, 'B+': 24, 'B-': 3, 'AB+': 5, 'AB-': 1 };
  bStock = {};
  for (const t of BLOOD_TYPES) bStock[t] = Math.max(0, Math.round(base[t] * f));
  bStock0 = Object.assign({}, bStock);
}
function newBatch() {
  const n = 6 + Math.floor(Math.random() * 3);
  bReqs = [];
  for (let i = 0; i < n; i++) {
    const r = Math.random(); let acc = 0, type = 'O+';
    for (let k = 0; k < BLOOD_TYPES.length; k++) { acc += BLOOD_FREQ[k]; if (r <= acc) { type = BLOOD_TYPES[k]; break; } }
    const pr = Math.random();
    bReqs.push({ id: 'PT-' + (104 + i * 7), type, units: 1 + Math.floor(Math.random() * 3),
                 pri: pr < 0.35 ? 'P1' : pr < 0.75 ? 'P2' : 'P3', filled: 0, from: {} });
  }
}
function solveBlood() {
  for (const r of bReqs) { r.filled = 0; r.from = {}; }
  bStock = Object.assign({}, bStock0);
  const types = BLOOD_TYPES.filter(t => bStock[t] > 0);
  const S = 0, T = 1 + types.length + bReqs.length;
  const f = new MCMF(T + 1);
  types.forEach((t, i) => f.addEdge(S, 1 + i, bStock[t], 0));
  bReqs.forEach((r, j) => f.addEdge(1 + types.length + j, T, r.units, 0));
  const em = [];
  types.forEach((t, i) => bReqs.forEach((r, j) => {
    if (!compatible(t, r.type)) return;
    const c = UNIVERSALITY[t] + (t === r.type ? -3 : 0) + (r.pri === 'P1' ? -14 : r.pri === 'P2' ? -7 : 0) + 20;
    em.push({ e: f.addEdge(1 + i, 1 + types.length + j, r.units, c), t, j });
  }));
  const res = f.run(S, T);
  const alloc = [];
  for (const x of em) {
    const used = bReqs[x.j].units - f.cap[x.e];
    if (used > 0) {
      alloc.push({ from: x.t, to: x.j, units: used });
      bReqs[x.j].filled += used;
      bReqs[x.j].from[x.t] = (bReqs[x.j].from[x.t] || 0) + used;
      bStock[x.t] -= used;
    }
  }
  return { alloc, flow: res.flow, cost: res.cost, iters: res.iters };
}
function drawBlood(sol) {
  const g = bCv.getContext('2d'), W = bCv.width, H = bCv.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#0d151d'; g.fillRect(0, 0, W, H);
  const lx = 300, rx = 790, top = 72, gapL = (H - top - 48) / 7;
  const ry = i => top + (bReqs.length > 1 ? (H - top - 48) * i / (bReqs.length - 1) : 0);
  g.font = '600 12px "IBM Plex Mono", monospace'; g.fillStyle = '#8295a8';
  g.fillText('BLOOD BANK STOCK', 92, 34);
  g.textAlign = 'right'; g.fillText('PATIENT REQUESTS', W - 92, 34); g.textAlign = 'left';
  for (const a of sol.alloc) {
    const i = BLOOD_TYPES.indexOf(a.from), y1 = top + i * gapL, y2 = ry(a.to);
    const exact = bReqs[a.to].type === a.from;
    g.strokeStyle = exact ? 'rgba(56,201,164,.72)' : 'rgba(239,176,47,.68)';
    g.lineWidth = 1.2 + a.units * 1.5;
    g.beginPath(); g.moveTo(lx + 2, y1);
    g.bezierCurveTo(lx + 150, y1, rx - 160, y2, rx - 10, y2); g.stroke();
  }
  BLOOD_TYPES.forEach((t, i) => {
    const y = top + i * gapL, w0 = bStock0[t] || 0, left = bStock[t] || 0;
    g.fillStyle = '#16212d'; g.beginPath(); g.roundRect(92, y - 13, lx - 100, 26, 5); g.fill();
    const barW = (lx - 112) * (w0 ? left / Math.max(w0, 1) : 0);
    g.fillStyle = w0 && left / w0 < 0.25 ? 'rgba(255,95,116,.3)' : 'rgba(56,201,164,.22)';
    g.beginPath(); g.roundRect(98, y - 9, Math.max(0, barW), 18, 3); g.fill();
    g.fillStyle = '#dce6f0'; g.font = '600 12px "IBM Plex Mono", monospace';
    g.fillText(t, 104, y + 4);
    g.fillStyle = left === 0 ? '#ff5f74' : '#8295a8'; g.textAlign = 'right';
    g.font = '500 11px "IBM Plex Mono", monospace';
    g.fillText(left + ' / ' + w0 + ' units', lx - 14, y + 4); g.textAlign = 'left';
  });
  bReqs.forEach((r, j) => {
    const y = ry(j), unmet = r.units - r.filled;
    g.fillStyle = '#16212d'; g.beginPath(); g.roundRect(rx, y - 15, W - rx - 92, 30, 5); g.fill();
    g.fillStyle = PRI_COL[r.pri]; g.beginPath(); g.roundRect(rx, y - 15, 3.5, 30, 2); g.fill();
    g.font = '600 12px "IBM Plex Mono", monospace'; g.fillStyle = '#dce6f0';
    g.fillText(r.id + '  ' + r.type, rx + 14, y + 4);
    g.font = '500 11px "IBM Plex Mono", monospace'; g.textAlign = 'right';
    g.fillStyle = unmet > 0 ? '#ff5f74' : '#38c9a4';
    g.fillText(r.filled + ' of ' + r.units + (unmet > 0 ? '  short ' + unmet : ''), W - 104, y + 4);
    g.textAlign = 'left'; g.fillStyle = '#5d7085'; g.font = '500 10px "IBM Plex Mono", monospace';
    g.fillText(r.pri, rx + 14, y - 18);
  });
  g.font = '500 11px "IBM Plex Mono", monospace';
  g.fillStyle = 'rgba(56,201,164,.9)'; g.fillText('— exact match', 92, H - 14);
  g.fillStyle = 'rgba(239,176,47,.9)'; g.fillText('— compatible substitution', 212, H - 14);
}
function renderBlood() {
  const sol = solveBlood();
  drawBlood(sol);
  const exact = sol.alloc.filter(a => bReqs[a.to].type === a.from).reduce((s, a) => s + a.units, 0);
  const sub = sol.flow - exact;
  const need = bReqs.reduce((s, r) => s + r.units, 0);
  document.getElementById('btable').innerHTML =
    '<table class="data"><thead><tr><th>patient</th><th>needs</th><th>issued</th><th>from</th></tr></thead><tbody>' +
    bReqs.map(r => '<tr><td>' + r.id + ' <span style="color:' + PRI_COL[r.pri] + '">' + r.pri + '</span> ' + r.type +
      '</td><td>' + r.units + '</td><td' + (r.filled < r.units ? ' class="lo"' : ' class="hi"') + '>' + r.filled +
      '</td><td>' + (Object.keys(r.from).map(k => r.from[k] + '×' + k).join(' ') || '—') + '</td></tr>').join('') +
    '</tbody></table>';
  const oneg = (bStock0['O-'] || 0) - (bStock['O-'] || 0);
  document.getElementById('bnote').innerHTML = '<p><b>' + sol.flow + ' of ' + need + '</b> units issued — ' +
    exact + ' exact match' + (exact === 1 ? '' : 'es') + ', ' + sub + ' compatible substitution' +
    (sub === 1 ? '' : 's') + '. The solver explored ' + sol.iters + ' shortest-path relaxations to prove this is the cheapest allocation that issues ' + sol.flow + ' units.</p>' +
    '<p>O-negative units spent: <b>' + oneg + '</b>' + (oneg === 0 ?
      ' — the universal supply was protected because compatible common types were available.' :
      ' — spent only where nothing else was compatible or in stock.') + '</p>';
}

/* ================= measured results ================= */
let FINDINGS = [
  ['Shortest path',
   '400 random origin–destination queries on the real network: 38,955 nodes, 101,438 directed arcs. ALT preprocessing is 12 landmarks, 209 ms, 7.1 MB of forward and backward tables.',
   table(['algorithm','settled','ms','speedup','error'], [
     ['Dijkstra','19,733','2.90','1.00×','optimal'],
     ['A* great-circle','9,519','1.86','2.07×','optimal'],
     ['Bidirectional Dijkstra','7,866','1.31','2.51×','optimal'],
     ['ALT A*, 12 landmarks','1,524','0.76','12.94×','optimal'],
     ['Weighted ALT, w = 1.5','1,064','0.50','18.55×','+5.3% (worst +30%)'],
     ['Weighted ALT, w = 3.0','877','0.38','22.49×','+40.2% (worst +134%)'],
   ], (i,j)=>i===3 && j>0),
   'Landmark bounds settle <b>12.9× fewer nodes</b> than Dijkstra and still return the exact optimum. On the synthetic map this project started from, the same technique bought only 6.2× — real street networks are where it earns its keep. Giving up optimality on top of that is a bad trade: w = 1.5 already returns routes up to 30% slower.'],

  ['Routine operations',
   'Ablation over 12 paired replications of 48 simulated hours, 6 calls an hour, 8 units, identical incident streams. Minutes.',
   table(['policy','mean','p90','P1','≤ 8 min'], [
     ['A · nearest idle unit','17.02','29.0','20.21','18.8%'],
     ['B · + divert returning units','14.10','23.6','15.03','23.3%'],
     ['C · + optimal assignment','14.13','23.7','15.09','23.4%'],
     ['D · arrival order (FCFS)','14.23','24.4','14.65','23.1%'],
   ], (i,j)=>i===1 && (j===1||j===2)),
   '<b>Diverting units that are already driving back to base is worth 17.2% of mean response</b> (t = −8.04) — by far the largest dispatch effect measured. On the synthetic road map it came out 1.7% <i>worse</i>. Real geometry reversed the finding: Kumasi\'s hospitals sit close together near the centre, so a unit heading home passes through exactly the areas where the next call appears. Optimal assignment still changes nothing day to day (+0.2%, t = 1.31), because <b>97.0% of dispatch rounds offer no choice</b> — one open call, or one free unit.'],

  ['Mass casualty',
   'Clustered casualties, 12 units available, 120 paired replications per size. P1 mean response under each rule, and the change in the priority-weighted objective.',
   table(['scenario','optimal','greedy','P1 change','objective'], [
     ['4 casualties','9.59','10.75','−10.8%','−4.5%'],
     ['8 casualties','11.72','15.53','−24.5%','−10.9%'],
     ['12 casualties','12.01','18.16','−33.9%','−14.3%'],
     ['16 casualties','41.16','42.25','−2.6%','−1.5%'],
   ], (i,j)=>j===3 && i<3),
   'This is where the Hungarian algorithm pays. With twelve casualties it reaches the <b>most critical patients in 12.0 minutes instead of 18.2</b>. Mean response barely moves (15.10 against 15.17) — the two rules reach the same people equally fast on average and differ in <i>who they reach first</i>. At sixteen casualties against twelve units the advantage collapses: the binding constraint stops being allocation and becomes capacity.'],

  ['Where units wait',
   'Eight ambulances at hospital bases against eight at p-median standby posts, on identical call streams. Mean response in minutes, swept across call volume. The last row is demand that rises and falls across the day with the same daily total as a flat 6 calls/hour.',
   table(['load','at hospitals','optimised','change','t'], [
     ['2 calls/h','10.91','8.55','−21.7%','−20.66'],
     ['4 calls/h','11.73','10.30','−12.2%','−10.61'],
     ['6 calls/h','13.89','13.02','−6.3%','−7.35'],
     ['7 calls/h','16.01','15.69','−2.0%','−1.76'],
     ['8 calls/h','20.88','20.19','−3.3%','−3.18'],
     ['diurnal','18.40','18.03','−2.1%','−3.10'],
   ], (i,j)=>i<3 && j===3),
   'Better standby posts are worth a great deal when the fleet has slack and almost nothing when it does not. The p-median solution raises 8-minute coverage of demand from <b>41% to 67%</b> on paper; run end to end it cuts mean response 6.4% (t = −8.15) at 6 calls an hour, and fades to nothing by 7. Restore the slack and it returns: on the same day-and-night demand, 10 units give −12.3% and 12 units −17.8%. <b>Siting and fleet size are complements, not substitutes.</b>'],

  ['Capacity is a cliff',
   'Mean response against call rate, 8 units at hospital bases, optimal assignment with diversion.',
   table(['calls/hour','mean','p90','≤ 8 min'], [
     ['2','10.79','18.0','33.8%'], ['4','11.38','19.2','31.0%'], ['6','13.15','21.7','25.5%'],
     ['7','15.01','25.0','21.2%'], ['8','18.13','30.9','17.0%'], ['9','26.60','47.1','11.5%'],
     ['10','50.49','83.8','6.8%'],
   ], (i,j)=>i<2 && j>0),
   'Between six and ten calls an hour the mean response goes from <b>13.2 to 50.5 minutes</b>. Nothing in the dispatch logic holds that line. Past roughly eight calls an hour the queue grows faster than eight units can clear it, and the only remaining levers are more vehicles or shorter hospital turnaround — which, at 12–22 minutes per patient, is a third of every call\'s committed time.'],
];
function table(head, rows, hi) {
  return '<div class="scroll"><table class="data"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map((r, i) => '<tr>' + r.map((c, j) =>
      '<td' + (hi && hi(i, j) ? ' class="hi"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
function renderFindings() {
  if (!FINDINGS) return;
  document.getElementById('findings').innerHTML = FINDINGS.map(([h, sub, tbl, verdict]) =>
    '<div class="card"><div class="head"><h2>' + h + '</h2><p>' + sub + '</p></div>' + tbl +
    '<div class="verdict">' + verdict + '</div></div>').join('');
}

/* ================= tabs ================= */
const tabs = [['t-dispatch', 'p-dispatch'], ['t-routing', 'p-routing'], ['t-blood', 'p-blood'], ['t-findings', 'p-findings']];
let routingDrawn = false, bloodDrawn = false;
function wireTabs() {
  for (const [tid, pid] of tabs) {
    document.getElementById(tid).addEventListener('click', () => {
      for (const [t2, p2] of tabs) {
        document.getElementById(t2).setAttribute('aria-selected', String(t2 === tid));
        document.getElementById(p2).hidden = p2 !== pid;
      }
      if (pid === 'p-routing' && !routingDrawn) { routingDrawn = true; rebuildRBase(); }
      if (pid === 'p-blood' && !bloodDrawn) { bloodDrawn = true; newBatch(); newStock(1); renderBlood(); }
    });
  }
}

/* ================= boot ================= */
function status(msg) {
  const g = mapCv.getContext('2d');
  g.fillStyle = '#070c11'; g.fillRect(0, 0, mapCv.width, mapCv.height);
  g.fillStyle = '#8295a8'; g.font = '500 20px "IBM Plex Mono", monospace'; g.textAlign = 'center';
  g.fillText(msg, mapCv.width / 2, mapCv.height / 2);
  g.textAlign = 'left';
}

async function boot() {
  readColours();
  status('Loading the Kumasi road network…');
  const res = await fetch('data/kumasi-network.json');
  if (!res.ok) throw new Error('could not load the road network (' + res.status + ')');
  const data = await res.json();
  status('Building the routing graph…');
  NET = buildNetwork(data);
  await new Promise(r => setTimeout(r, 0));
  status('Precomputing landmark distance tables…');
  await new Promise(r => setTimeout(r, 0));
  CTX = makeContext(NET, 12);
  ALT = CTX.alt;
  OPT_POSTS = OPT_POST_NODES.filter(i => i < NET.n);

  document.getElementById('s-nodes').textContent = NET.n.toLocaleString('en-US');
  document.getElementById('s-edges').textContent = NET.m.toLocaleString('en-US');

  view = makeView(mapCv); view.fit();
  rView = makeView(rCv); rView.fit();
  attachNav(mapCv, view, rebuildBase);
  attachNav(rCv, rView, rebuildRBase);
  rs = NET.facilities[0].node;
  rg = NET.facilities[4].node;

  buildControls();
  wireTabs();

  document.getElementById('play').addEventListener('click', e => {
    playing = !playing;
    e.target.textContent = playing ? 'Pause' : 'Start';
    if (playing) { lastTs = performance.now(); rafId = requestAnimationFrame(tick); }
    else if (rafId) cancelAnimationFrame(rafId);
  });
  document.getElementById('reset').addEventListener('click', () => rebuild());
  document.getElementById('mci').addEventListener('click', () => {
    const cmp = sim.injectCluster(10);
    if (cmp && cmp.greedy > 0) {
      const gain = 100 * (cmp.greedy - cmp.optimal) / cmp.greedy;
      sim.log.push({ t: sim.t, m: 'assignment solved for ' + cmp.size + ' units · optimal objective ' +
        gain.toFixed(1) + '% better than greedy on this instance' });
    }
    renderAll();
  });
  bindSeg('speed', v => { speed = parseFloat(v); });
  document.getElementById('rrun').addEventListener('click', () => runRouting());
  document.getElementById('rrand').addEventListener('click', () => {
    const pool = NET.settlements;
    const pick = () => pool[Math.floor(Math.random() * pool.length)].node;
    rs = pick(); do { rg = pick(); } while (rg === rs);
    runRouting();
  });
  document.getElementById('brun').addEventListener('click', renderBlood);
  document.getElementById('bnew').addEventListener('click', () => { newBatch(); newStock(bScarce); renderBlood(); });
  bindSeg('bscarce', v => { bScarce = parseFloat(v); newStock(bScarce); renderBlood(); });

  renderFindings();
  rebuild();
  rebuildBase();
  /* open in a working state: a few simulated hours before the first frame */
  sim.stepTo(2.5 * 3600); simT = sim.t; renderAll();
}

boot().catch(err => {
  status('Could not start: ' + err.message);
  console.error(err);
});
