/* ================= UI ================= */
'use strict';
const NET = buildNetwork();
const ALT = buildALT(NET, 8);
const H_GEO = (u, t) => NET.h(u, t);
const H_ALT = (u, t) => altH(ALT, u, t);
const OPT_POSTS = ['adum', 'santasi', 'suame', 'oforikrom', 'dichemso', 'sofoline', 'ahinsan', 'airport']
  .map(id => NET.index.get(id));

const LABEL = new Set(['kejetia', 'adum', 'asokwa', 'knust', 'suame', 'bantama', 'santasi', 'sofoline',
  'tafo', 'atonsu', 'abuakwa', 'manhyia', 'oforikrom', 'kwadaso', 'fumesua', 'daban', 'asawase', 'pankrono']);
const SHORT = { kath: 'KATH', manhyia_h: 'Manhyia Hosp', suntreso: 'Suntreso', tafo_h: 'Tafo Hosp',
  knust_h: 'KNUST Hosp', south_h: 'Kumasi South', asokwa_h: 'Asokwa SDA' };
const CSS = getComputedStyle(document.documentElement);
const C = k => CSS.getPropertyValue(k).trim();
const COL = { p1: C('--p1'), p2: C('--p2'), p3: C('--p3'), good: C('--good'), accent: C('--accent'),
  route: C('--route'), muted: C('--muted'), text: C('--text'), crit: C('--crit'), warn: C('--warn') };
const PRI_COL = { P1: COL.p1, P2: COL.p2, P3: COL.p3 };

/* ---------- projection ---------- */
let B = { la0: 9, la1: -9, lo0: 9, lo1: -9 };
for (const n of NET.nodes) {
  B.la0 = Math.min(B.la0, n.lat); B.la1 = Math.max(B.la1, n.lat);
  B.lo0 = Math.min(B.lo0, n.lng); B.lo1 = Math.max(B.lo1, n.lng);
}
const KX = Math.cos(((B.la0 + B.la1) / 2) * Math.PI / 180);
function projector(w, h, pad) {
  const dw = (B.lo1 - B.lo0) * KX, dh = (B.la1 - B.la0);
  const s = Math.min((w - 2 * pad) / dw, (h - 2 * pad) / dh);
  const ox = (w - dw * s) / 2, oy = (h - dh * s) / 2;
  return (lat, lng) => [ox + (lng - B.lo0) * KX * s, oy + (B.la1 - lat) * s];
}

/* ---------- static base map, drawn once per canvas ---------- */
function drawBase(cv, opts = {}) {
  const g = cv.getContext('2d'), P = projector(cv.width, cv.height, 22);
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#070c11'; g.fillRect(0, 0, cv.width, cv.height);
  const style = { highway: ['#36566f', 2.5], arterial: ['#2d485e', 1.8], collector: ['#27394b', 1.3], local: ['#223442', 1.05] };
  for (const cls of ['local', 'collector', 'arterial', 'highway']) {
    g.strokeStyle = style[cls][0]; g.lineWidth = style[cls][1]; g.lineCap = 'round';
    g.beginPath();
    for (const e of NET.edges) {
      if (e.cls !== cls) continue;
      const a = NET.nodes[e.a], b = NET.nodes[e.b];
      const [x1, y1] = P(a.lat, a.lng), [x2, y2] = P(b.lat, b.lng);
      g.moveTo(x1, y1); g.lineTo(x2, y2);
    }
    g.stroke();
  }
  g.font = '500 10.5px "IBM Plex Mono", monospace';
  g.fillStyle = '#6f8396'; g.textAlign = 'left';
  for (const n of NET.nodes) {
    if (!LABEL.has(n.id)) continue;
    const [x, y] = P(n.lat, n.lng);
    const flip = x > cv.width - 110;
    g.textAlign = flip ? 'right' : 'left';
    g.fillText(n.name, x + (flip ? -6 : 6), y + 3.5);
  }
  g.textAlign = 'left';
  for (const i of NET.hospitals) {
    const n = NET.nodes[i], [x, y] = P(n.lat, n.lng);
    g.strokeStyle = '#e8f0f7'; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y - 4); g.lineTo(x, y + 4); g.stroke();
    g.fillStyle = '#b9ccdd'; g.font = '600 10px "IBM Plex Mono", monospace';
    const fl = x > cv.width - 120;
    g.textAlign = fl ? 'right' : 'left';
    g.fillText(SHORT[n.id] || n.name, x + (fl ? -7 : 7), y - 4);
    g.textAlign = 'left';
  }
  if (opts.posts) {
    g.strokeStyle = COL.accent; g.lineWidth = 1.3;
    for (const i of opts.posts) {
      const n = NET.nodes[i], [x, y] = P(n.lat, n.lng);
      g.strokeRect(x - 4.5, y - 4.5, 9, 9);
    }
  }
  g.fillStyle = '#4a5c6d'; g.font = '400 10px "IBM Plex Mono", monospace'; g.textAlign = 'right';
  g.fillText('Kumasi Metropolitan Area · ' + NET.nodes.length + ' nodes · hand-placed landmark geometry', cv.width - 14, cv.height - 12);
  return P;
}

/* ---------- geometry helpers ---------- */
function alongPath(p, elapsed) {
  const tot = p.cum[p.cum.length - 1] || 1;
  const d = Math.max(0, Math.min(tot, elapsed));
  let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < d) i++;
  const t0 = p.cum[i - 1], t1 = p.cum[i], f = t1 > t0 ? (d - t0) / (t1 - t0) : 0;
  const a = NET.nodes[p.nodes[i - 1]], b = NET.nodes[p.nodes[i]];
  return [a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f, i];
}
function ambPos(a, t) {
  if (a.path && (a.state === 'enroute' || a.state === 'transport' || a.state === 'returning')) {
    return alongPath(a.path, t - a.legStart);
  }
  const n = NET.nodes[a.state === 'onscene' && a.inc ? a.inc.node : a.at];
  return [n.lat, n.lng, 0];
}
const AMB_COL = { idle: COL.good, enroute: COL.accent, onscene: '#ffffff',
  transport: COL.route, handover: '#7d93a7', returning: '#59829e' };
const fmt = s => (s / 60).toFixed(1);
const clock = t => 'day ' + (Math.floor(t / 86400) + 1) + ' · ' +
  String(Math.floor(t / 3600) % 24).padStart(2, '0') + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0');

/* ================= live dispatch ================= */
const mapCv = document.getElementById('map');
const dyn = document.createElement('canvas');
dyn.width = mapCv.width; dyn.height = mapCv.height;
let baseCv = document.createElement('canvas');
baseCv.width = mapCv.width; baseCv.height = mapCv.height;
let PROJ;

const cfg = { lambdaPerHour: 6, fleet: 8, strategy: 'hungarian', divert: true, surge: 1, optPosts: false };
let sim, playing = false, speed = 60, simT = 0, rafId = null, lastTs = 0;

function rebuild() {
  sim = new Sim(NET, {
    seed: 1000 + Math.floor(Math.random() * 9000),
    lambdaPerHour: cfg.lambdaPerHour, fleet: cfg.fleet, strategy: cfg.strategy,
    divert: cfg.divert, surge: cfg.surge, bases: cfg.optPosts ? OPT_POSTS : null,
  });
  simT = 0;
  PROJ = drawBase(baseCv, { posts: cfg.optPosts ? OPT_POSTS : NET.hospitals });
  renderAll();
}
function renderAll() { drawDispatch(); drawTiles(); drawHist(); drawLog(); }

function drawDispatch() {
  const g = mapCv.getContext('2d');
  g.clearRect(0, 0, mapCv.width, mapCv.height);
  g.drawImage(baseCv, 0, 0);
  const t = sim.t;
  /* active routes */
  for (const a of sim.amb) {
    if (!a.path || (a.state !== 'enroute' && a.state !== 'transport')) continue;
    const [, , idx] = alongPath(a.path, t - a.legStart);
    g.strokeStyle = a.state === 'enroute' ? 'rgba(246,168,35,.62)' : 'rgba(76,194,241,.5)';
    g.lineWidth = a.state === 'enroute' ? 2.1 : 1.6;
    g.beginPath();
    for (let i = Math.max(0, idx - 1); i < a.path.nodes.length; i++) {
      const n = NET.nodes[a.path.nodes[i]], [x, y] = PROJ(n.lat, n.lng);
      if (i === Math.max(0, idx - 1)) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  /* incidents still waiting or being reached */
  const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 320);
  for (const inc of sim.incidents) {
    if (inc.onSceneAt !== null && t - inc.onSceneAt > 90) continue;
    const n = NET.nodes[inc.node], [x, y] = PROJ(n.lat, n.lng);
    const col = PRI_COL[inc.pri.k];
    if (inc.onSceneAt === null) {
      g.strokeStyle = col; g.globalAlpha = 0.16 + 0.26 * pulse; g.lineWidth = 1.4;
      g.beginPath(); g.arc(x, y, 7 + 8 * pulse, 0, 6.2832); g.stroke();
      g.globalAlpha = 1;
    }
    g.fillStyle = inc.onSceneAt === null ? col : 'rgba(120,140,155,.6)';
    g.beginPath(); g.arc(x, y, inc.pri.k === 'P1' ? 4.4 : 3.5, 0, 6.2832); g.fill();
  }
  /* ambulances */
  for (const a of sim.amb) {
    const [lat, lng] = ambPos(a, t), [x, y] = PROJ(lat, lng);
    g.fillStyle = AMB_COL[a.state];
    g.beginPath(); g.roundRect(x - 4, y - 4, 8, 8, 2); g.fill();
    if (a.state !== 'idle') {
      g.strokeStyle = AMB_COL[a.state]; g.globalAlpha = .45; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, 7.5, 0, 6.2832); g.stroke(); g.globalAlpha = 1;
    }
    g.fillStyle = '#071019'; g.font = '600 7px "IBM Plex Mono", monospace'; g.textAlign = 'center';
    g.fillText(String(a.id), x, y + 2.5);
  }
  document.getElementById('s-clock').textContent = clock(t);
}

function drawTiles() {
  const s = sim.stats();
  const busy = sim.amb.filter(a => a.state !== 'idle').length;
  const tgt = s.onTarget * 100;
  const cls = v => v >= 50 ? 'ok' : v >= 30 ? 'warn' : 'bad';
  const tiles = [
    ['mean response', s.served ? fmt(s.mean) : '—', 'min', s.served ? (s.mean <= 540 ? 'ok' : s.mean <= 900 ? 'warn' : 'bad') : ''],
    ['90th percentile', s.served ? fmt(s.p90) : '—', 'min', s.served ? (s.p90 <= 900 ? 'ok' : s.p90 <= 1500 ? 'warn' : 'bad') : ''],
    ['reached ≤ 8 min', s.served ? tgt.toFixed(0) : '—', '%', s.served ? cls(tgt) : ''],
    ['P1 mean response', s.byPri.P1.n ? fmt(s.byPri.P1.mean) : '—', 'min', s.byPri.P1.n ? (s.byPri.P1.mean <= 540 ? 'ok' : s.byPri.P1.mean <= 900 ? 'warn' : 'bad') : ''],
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
  const W = cv.width, Hh = cv.height, pad = { l: 54, r: 14, t: 16, b: 42 };
  const bins = new Array(16).fill(0);
  for (const r of sim.responses) bins[Math.min(15, Math.floor(r.rt / 120))]++;
  const max = Math.max(1, ...bins);
  const bw = (W - pad.l - pad.r) / bins.length;
  g.strokeStyle = '#22313f'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(pad.l, Hh - pad.b + .5); g.lineTo(W - pad.r, Hh - pad.b + .5); g.stroke();
  /* 8-minute target line sits on bin boundary 4 */
  const tx = pad.l + 4 * bw;
  g.setLineDash([5, 5]); g.lineWidth = 1.6; g.strokeStyle = COL.good; g.globalAlpha = .8;
  g.beginPath(); g.moveTo(tx, pad.t); g.lineTo(tx, Hh - pad.b); g.stroke();
  g.setLineDash([]); g.globalAlpha = 1;
  g.fillStyle = COL.good; g.font = '500 19px "IBM Plex Mono", monospace'; g.textAlign = 'left';
  g.fillText('8 min target', tx + 8, pad.t + 17);
  bins.forEach((v, i) => {
    const h = (Hh - pad.t - pad.b) * v / max;
    g.fillStyle = i < 4 ? COL.good : i < 8 ? COL.warn : COL.crit;
    g.globalAlpha = v ? .85 : .25;
    g.fillRect(pad.l + i * bw + 1, Hh - pad.b - h, bw - 2, Math.max(v ? 2 : 1, h));
  });
  g.globalAlpha = 1;
  g.fillStyle = '#6f8396'; g.font = '400 18px "IBM Plex Mono", monospace'; g.textAlign = 'center';
  for (const i of [0, 4, 8, 12, 15]) g.fillText(i === 15 ? '30+' : String(i * 2), pad.l + i * bw + bw / 2, Hh - 14);
  g.fillText('minutes to reach the patient', W / 2, Hh - 2);
  g.textAlign = 'right';
  g.fillText(String(max), pad.l - 9, pad.t + 16);
  g.fillText('0', pad.l - 9, Hh - pad.b);
  g.textAlign = 'left';
}

function drawLog() {
  const el = document.getElementById('log');
  const rows = sim.log.slice(-60).reverse().map(l => {
    const k = l.mci ? 'p1' : /on scene/.test(l.m) ? 'ok' : /P1/.test(l.m) ? 'p1' : '';
    return '<div class="' + k + '"><span class="t">' + clock(l.t).slice(6) + '</span>  <b>' + l.m + '</b></div>';
  });
  el.innerHTML = rows.join('') || '<div>Waiting for the first call.</div>';
}

/* ---------- controls ---------- */
function slider(id, label, min, max, step, val, unit, hint) {
  return '<div class="ctl"><label for="' + id + '"><span>' + label + '</span><b id="' + id +
    '-v">' + val + unit + '</b></label><input type="range" id="' + id + '" min="' + min + '" max="' + max +
    '" step="' + step + '" value="' + val + '">' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div>';
}
document.getElementById('controls').innerHTML =
  slider('c-lam', 'Call rate', 1, 10, 0.5, 6, ' /hour', 'Eight units saturate near 8 calls an hour. Past that, waiting time runs away.') +
  slider('c-fleet', 'Ambulances', 3, 16, 1, 8, ' units', '') +
  slider('c-surge', 'Traffic', 1, 2, 0.1, 1, '×', 'Multiplies every street travel time. 1.6× is a Kumasi weekday peak.') +
  '<div class="ctl"><label><span>Assignment rule</span></label><div class="seg pickrow" id="c-strategy" role="group">' +
  '<button data-v="hungarian" aria-pressed="true">Optimal</button><button data-v="greedy" aria-pressed="false">Greedy nearest</button><button data-v="fcfs" aria-pressed="false">Arrival order</button></div>' +
  '<div class="hint">Optimal solves the full assignment problem with the Hungarian algorithm. It only differs from greedy when several calls are open at once.</div></div>' +
  '<div class="ctl"><label><span>Standby posts</span></label><div class="seg pickrow" id="c-posts" role="group">' +
  '<button data-v="0" aria-pressed="true">At hospitals</button><button data-v="1" aria-pressed="false">Optimised</button></div>' +
  '<div class="hint">Optimised posts come from the p-median solution on this network. Same fleet, different places to wait.</div></div>' +
  '<div class="ctl"><label for="c-divert"><span>Divert units returning to base</span></label>' +
  '<div class="pickrow"><button class="btn" id="c-divert" aria-pressed="true">On</button></div>' +
  '<div class="hint">Intuitive, and measurably worse: a diverted unit is pulled away from the post that was covering its area.</div></div>';

function bindSlider(id, key, unit, fmtv, live) {
  const el = document.getElementById(id), out = document.getElementById(id + '-v');
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    cfg[key] = v; out.textContent = (fmtv ? fmtv(v) : v) + unit;
    if (live && sim) { sim.o[key] = v; } else rebuild();
  });
}
bindSlider('c-lam', 'lambdaPerHour', ' /hour', null, true);
bindSlider('c-fleet', 'fleet', ' units', null, false);
bindSlider('c-surge', 'surge', '×', v => v.toFixed(1), true);
function bindSeg(id, fn) {
  const box = document.getElementById(id);
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    [...box.children].forEach(c => c.setAttribute('aria-pressed', String(c === b)));
    fn(b.dataset.v);
  });
}
bindSeg('c-strategy', v => { cfg.strategy = v; if (sim) sim.o.strategy = v; });
bindSeg('c-posts', v => { cfg.optPosts = v === '1'; rebuild(); });
document.getElementById('c-divert').addEventListener('click', e => {
  cfg.divert = !cfg.divert;
  e.target.setAttribute('aria-pressed', String(cfg.divert));
  e.target.textContent = cfg.divert ? 'On' : 'Off';
  if (sim) sim.o.divert = cfg.divert;
});
bindSeg('speed', v => { speed = parseFloat(v); });

const playBtn = document.getElementById('play');
playBtn.addEventListener('click', () => {
  playing = !playing;
  playBtn.textContent = playing ? 'Pause' : 'Start';
  if (playing) { lastTs = performance.now(); rafId = requestAnimationFrame(tick); }
  else if (rafId) cancelAnimationFrame(rafId);
});
document.getElementById('reset').addEventListener('click', () => { rebuild(); });
document.getElementById('mci').addEventListener('click', () => {
  const cmp = sim.injectCluster(10);
  if (cmp && cmp.greedy > 0) {
    const gain = 100 * (cmp.greedy - cmp.optimal) / cmp.greedy;
    sim.log.push({ t: sim.t, m: 'assignment solved for ' + cmp.size + ' units · optimal objective ' +
      gain.toFixed(1) + '% better than greedy on this instance' });
  }
  renderAll();
});

let acc = 0;
function tick(ts) {
  const dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
  simT += dt * speed;
  sim.stepTo(simT);
  drawDispatch();
  acc += dt;
  if (acc > 0.25) { acc = 0; drawTiles(); drawHist(); drawLog(); }
  if (playing) rafId = requestAnimationFrame(tick);
}

/* ================= routing lab ================= */
const rCv = document.getElementById('rmap');
const rBase = document.createElement('canvas');
rBase.width = rCv.width; rBase.height = rCv.height;
let rProj = drawBase(rBase, {});
let rs = NET.index.get('abuakwa'), rg = NET.index.get('fumesua');

function runRouting() {
  const t = n => { const a = performance.now(); let r; for (let i = 0; i < 40; i++) r = n(); return [r, (performance.now() - a) / 40 * 1000]; };
  const [dj, tdj] = t(() => astarH(NET, rs, rg, () => 0, 1, 1, true));
  const [ag, tag] = t(() => astarH(NET, rs, rg, H_GEO, 1, 1, true));
  const [bd, tbd] = t(() => biDijkstra(NET, rs, rg));
  const [al, tal] = t(() => astarH(NET, rs, rg, H_ALT, 1, 1, true));
  const rows = [
    ['Dijkstra', dj.expanded, tdj, dj.cost],
    ['A* great-circle', ag.expanded, tag, ag.cost],
    ['Bidirectional Dijkstra', bd.expanded, tbd, bd.cost],
    ['ALT A*, 8 landmarks', al.expanded, tal, al.cost],
  ];
  document.getElementById('rtable').innerHTML =
    '<table class="data"><thead><tr><th>algorithm</th><th>settled</th><th>µs</th><th>min</th></tr></thead><tbody>' +
    rows.map(([n, e, ms, c]) => '<tr><td>' + n + '</td><td' + (e === Math.min(...rows.map(r => r[1])) ? ' class="hi"' : '') +
      '>' + e + '</td><td>' + ms.toFixed(0) + '</td><td>' + fmt(c) + '</td></tr>').join('') + '</tbody></table>';
  const a = NET.nodes[rs], b = NET.nodes[rg];
  document.getElementById('rnote').innerHTML = '<p><b>' + (a.name || 'road ' + rs) + '</b> to <b>' +
    (b.name || 'road ' + rg) + '</b> &mdash; ' + fmt(al.cost) + ' min by the fastest route. Every algorithm here returns the same travel time; they differ only in how much of the city they examine to find it. ALT settled <b>' +
    (dj.expanded / al.expanded).toFixed(1) + '×</b> fewer nodes than Dijkstra on this query.</p>';

  /* draw: Dijkstra's settled set faint, ALT's bright, path on top */
  const g = rCv.getContext('2d');
  g.clearRect(0, 0, rCv.width, rCv.height); g.drawImage(rBase, 0, 0);
  const dot = (set, col, r, al2) => {
    g.fillStyle = col; g.globalAlpha = al2;
    for (const u of set) { const n = NET.nodes[u], [x, y] = rProj(n.lat, n.lng); g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.globalAlpha = 1;
  };
  dot(dj.order, '#2b4a63', 2.1, .95);
  dot(al.order, '#7fd4f5', 2.1, .9);
  const path = pathFrom(NET, al.prevE, rs, rg) || [];
  g.strokeStyle = COL.route; g.lineWidth = 2.6; g.lineCap = 'round'; g.beginPath();
  path.forEach((u, i) => { const n = NET.nodes[u], [x, y] = rProj(n.lat, n.lng); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
  for (const [u, lab] of [[rs, 'origin'], [rg, 'destination']]) {
    const n = NET.nodes[u], [x, y] = rProj(n.lat, n.lng);
    g.fillStyle = COL.accent; g.beginPath(); g.arc(x, y, 5.5, 0, 6.2832); g.fill();
    g.fillStyle = '#0a1016'; g.font = '600 9px "IBM Plex Mono", monospace'; g.textAlign = 'center';
    g.fillText(lab === 'origin' ? 'A' : 'B', x, y + 3);
  }
  g.textAlign = 'left'; g.fillStyle = '#9fb3c6'; g.font = '500 11px "IBM Plex Mono", monospace';
  g.fillText('dark blue: nodes Dijkstra settled (' + dj.expanded + ')', 28, 30);
  g.fillStyle = '#7fd4f5';
  g.fillText('light blue: nodes ALT A* settled (' + al.expanded + ')', 28, 47);
}
document.getElementById('rrun').addEventListener('click', runRouting);
document.getElementById('rrand').addEventListener('click', () => {
  const pick = () => NET.hubs[Math.floor(Math.random() * NET.hubs.length)];
  rs = pick(); do { rg = pick(); } while (rg === rs);
  runRouting();
});
document.getElementById('rbench').addEventListener('click', e => {
  e.target.textContent = 'Running…';
  setTimeout(() => {
    const N = NET.nodes.length, pairs = [];
    while (pairs.length < 300) { const a = Math.floor(Math.random() * N), b = Math.floor(Math.random() * N); if (a !== b) pairs.push([a, b]); }
    const algs = [['Dijkstra', () => 0, 1], ['A* great-circle', H_GEO, 1], ['ALT A*', H_ALT, 1], ['Weighted ALT, w=1.5', H_ALT, 1.5]];
    const opt = pairs.map(([a, b]) => astarH(NET, a, b, () => 0, 1).cost);
    const out = algs.map(([name, h, w]) => {
      for (let i = 0; i < 30; i++) astarH(NET, pairs[i][0], pairs[i][1], h, w);
      let exp = 0, err = 0;
      const t0 = performance.now();
      pairs.forEach(([a, b], i) => { const r = astarH(NET, a, b, h, w); exp += r.expanded; err += (r.cost - opt[i]) / opt[i]; });
      const us = (performance.now() - t0) / pairs.length * 1000;
      return [name, exp / pairs.length, us, err / pairs.length * 100];
    });
    const best = Math.min(...out.map(o => o[1]));
    document.getElementById('rtable').innerHTML =
      '<table class="data"><thead><tr><th>300 random queries</th><th>settled</th><th>µs</th><th>error</th></tr></thead><tbody>' +
      out.map(([n, ex, us, er]) => '<tr><td>' + n + '</td><td' + (ex === best ? ' class="hi"' : '') + '>' + ex.toFixed(0) +
        '</td><td>' + us.toFixed(0) + '</td><td' + (er > 0.001 ? ' class="lo"' : '') + '>' +
        (er > 0.001 ? '+' + er.toFixed(2) + '%' : 'optimal') + '</td></tr>').join('') + '</tbody></table>';
    document.getElementById('rnote').innerHTML = '<p>Measured in this browser, just now. Landmark bounds cut the search by roughly <b>' +
      (out[0][1] / out[2][1]).toFixed(1) + '×</b> with no loss of optimality. Relaxing admissibility on top of that (w = 1.5) buys very little and starts returning slower routes.</p>';
    e.target.textContent = 'Benchmark 300 queries';
  }, 20);
});

/* ================= blood allocation ================= */
const bCv = document.getElementById('bmap');
let bStock = {}, bReqs = [], bScarce = 1;

function newStock(f) {
  const base = { 'O+': 58, 'O-': 6, 'A+': 22, 'A-': 3, 'B+': 24, 'B-': 3, 'AB+': 5, 'AB-': 1 };
  bStock = {};
  for (const t of BLOOD_TYPES) bStock[t] = Math.max(0, Math.round(base[t] * f));
  bStock0 = Object.assign({}, bStock);
}
let bStock0 = {};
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
    em.push({ e: f.addEdge(1 + i, 1 + types.length + j, r.units, c), t, j, c });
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
  return { alloc, flow: res.flow, cost: res.cost, types, iters: res.iters };
}

function drawBlood(sol) {
  const g = bCv.getContext('2d'), W = bCv.width, Hh = bCv.height;
  g.clearRect(0, 0, W, Hh);
  g.fillStyle = '#0d151d'; g.fillRect(0, 0, W, Hh);
  const lx = 300, rx = 790, top = 72, gapL = (Hh - top - 48) / 7;
  const ry = i => top + (bReqs.length > 1 ? (Hh - top - 48) * i / (bReqs.length - 1) : 0);
  g.font = '600 12px "IBM Plex Mono", monospace'; g.fillStyle = '#8295a8'; g.textAlign = 'left';
  g.fillText('BLOOD BANK STOCK', 92, 34);
  g.textAlign = 'right'; g.fillText('PATIENT REQUESTS', W - 92, 34); g.textAlign = 'left';
  /* flows first, so boxes sit on top */
  for (const a of sol.alloc) {
    const i = BLOOD_TYPES.indexOf(a.from), y1 = top + i * gapL, y2 = ry(a.to);
    const exact = bReqs[a.to].type === a.from;
    g.strokeStyle = exact ? 'rgba(56,201,164,.72)' : 'rgba(239,176,47,.68)';
    g.lineWidth = 1.2 + a.units * 1.5;
    g.beginPath();
    g.moveTo(lx + 2, y1);
    g.bezierCurveTo(lx + 150, y1, rx - 160, y2, rx - 10, y2);
    g.stroke();
  }
  BLOOD_TYPES.forEach((t, i) => {
    const y = top + i * gapL, w0 = bStock0[t] || 0, left = bStock[t] || 0;
    g.fillStyle = '#16212d'; g.beginPath(); g.roundRect(92, y - 13, lx - 92 - 8, 26, 5); g.fill();
    const barW = (lx - 92 - 20) * (w0 ? left / Math.max(w0, 1) : 0);
    g.fillStyle = w0 && left / w0 < 0.25 ? 'rgba(255,95,116,.3)' : 'rgba(56,201,164,.22)';
    g.beginPath(); g.roundRect(98, y - 9, Math.max(0, barW), 18, 3); g.fill();
    g.fillStyle = '#dce6f0'; g.font = '600 12px "IBM Plex Mono", monospace'; g.textAlign = 'left';
    g.fillText(t, 104, y + 4);
    g.fillStyle = left === 0 ? '#ff5f74' : '#8295a8'; g.textAlign = 'right'; g.font = '500 11px "IBM Plex Mono", monospace';
    g.fillText(left + ' / ' + w0 + ' units', lx - 14, y + 4);
  });
  bReqs.forEach((r, j) => {
    const y = ry(j), unmet = r.units - r.filled;
    g.fillStyle = '#16212d'; g.beginPath(); g.roundRect(rx, y - 15, W - rx - 92, 30, 5); g.fill();
    g.fillStyle = PRI_COL[r.pri]; g.beginPath(); g.roundRect(rx, y - 15, 3.5, 30, 2); g.fill();
    g.textAlign = 'left'; g.font = '600 12px "IBM Plex Mono", monospace'; g.fillStyle = '#dce6f0';
    g.fillText(r.id + '  ' + r.type, rx + 14, y + 4);
    g.font = '500 11px "IBM Plex Mono", monospace'; g.textAlign = 'right';
    g.fillStyle = unmet > 0 ? '#ff5f74' : '#38c9a4';
    g.fillText(r.filled + ' of ' + r.units + (unmet > 0 ? '  short ' + unmet : ''), W - 104, y + 4);
    g.fillStyle = '#5d7085'; g.textAlign = 'left'; g.font = '500 10px "IBM Plex Mono", monospace';
    g.fillText(r.pri, rx + 14, y - 19 + 1);
  });
  g.textAlign = 'left'; g.font = '500 11px "IBM Plex Mono", monospace';
  g.fillStyle = 'rgba(56,201,164,.9)'; g.fillText('— exact match', 92, Hh - 14);
  g.fillStyle = 'rgba(239,176,47,.9)'; g.fillText('— compatible substitution', 212, Hh - 14);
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
  document.getElementById('bnote').innerHTML = '<p><b>' + sol.flow + ' of ' + need +
    '</b> units issued &mdash; ' + exact + ' exact match' + (exact === 1 ? '' : 'es') + ', ' + sub +
    ' compatible substitution' + (sub === 1 ? '' : 's') + '. The solver explored ' + sol.iters +
    ' shortest-path relaxations to prove this allocation is the cheapest one that issues ' + sol.flow + ' units.</p>' +
    '<p>O-negative units spent: <b>' + oneg + '</b>' +
    (oneg === 0 ? ' — the universal supply was protected because compatible common types were available.' :
      ' — spent only where nothing else was compatible or in stock.') + '</p>';
}
document.getElementById('brun').addEventListener('click', renderBlood);
document.getElementById('bnew').addEventListener('click', () => { newBatch(); newStock(bScarce); renderBlood(); });
bindSeg('bscarce', v => { bScarce = parseFloat(v); newStock(bScarce); renderBlood(); });

/* ================= measured results ================= */
const T1 = [['Dijkstra', 441, 78, '1.00×', 'optimal'], ['A* great-circle', 308, 69, '1.43×', 'optimal'],
  ['Bidirectional Dijkstra', 281, 46, '1.57×', 'optimal'], ['ALT A*, 8 landmarks', 71, 24, '6.24×', 'optimal'],
  ['Weighted ALT, w = 1.5', 62, 18, '7.13×', '+1.77%'], ['Weighted ALT, w = 3.0', 56, 28, '7.92×', '+14.1%']];
const T2 = [['A · nearest idle unit', '11.47', '21.3', '12.22', '40.4%'],
  ['B · + divert returning units', '11.66', '22.4', '11.94', '41.7%'],
  ['C · + optimal assignment', '11.66', '22.3', '11.90', '41.7%'],
  ['D · arrival order', '11.95', '23.4', '12.02', '41.2%']];
const T3 = [['4 casualties', '6.68', '8.88', '−24.8%', '−7.9%'], ['8 casualties', '10.30', '15.21', '−32.3%', '−12.5%'],
  ['12 casualties', '11.43', '20.01', '−42.9%', '−17.8%'], ['16 casualties', '37.81', '39.76', '−4.9%', '−2.1%']];
const T4 = [['4 posts', '10.30', '5.88', '42% → 76%', '−42.9%'], ['6 posts', '5.89', '4.73', '74% → 87%', '−19.6%'],
  ['8 posts', '5.59', '3.98', '74% → 93%', '−28.8%']];
const T5 = [['2', '22%', '7.5', '13.9', '61%'], ['4', '44%', '8.8', '16.5', '53%'], ['6', '66%', '12.4', '24.0', '38%'],
  ['7', '77%', '18.9', '36.7', '26%'], ['8', '88%', '35.8', '69.0', '13%'], ['9', '99%', '74.5', '137.2', '5%'],
  ['10', '110%', '162.3', '378.8', '3%']];
function table(head, rows, hi) {
  return '<div class="scroll"><table class="data"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map((r, i) => '<tr>' + r.map((c, j) =>
      '<td' + (hi && hi(i, j) ? ' class="hi"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}
document.getElementById('findings').innerHTML = [
  ['Shortest path', '500 random origin–destination queries on the 863-node, 1350-edge network. Preprocessing: 8 landmarks, 54 KB of distance tables, built in 22 ms.',
    table(['algorithm', 'settled', 'µs', 'speedup', 'error'], T1, (i, j) => i === 3 && j > 0),
    'Landmark bounds settle <b>6.2× fewer nodes</b> than Dijkstra and still return the exact optimum. Giving up admissibility on top of that buys almost nothing and starts returning routes up to 30% slower.'],
  ['Routine operations', 'Ablation over 16 paired replications of 48 simulated hours, 6 calls an hour, 8 units. Columns: mean response, 90th percentile, P1 mean, share reached within 8 minutes. Minutes.',
    table(['policy', 'mean', 'p90', 'P1', '≤ 8 min'], T2, (i, j) => i === 0 && (j === 1 || j === 2)),
    'Optimal assignment changed nothing in day-to-day running (t = −0.07) because <b>97.0% of dispatch rounds offered no choice</b> — one open call, or one free unit. On the rounds that did offer a choice it beat greedy 12% of the time, by 11.5% on the objective. Diverting units that were returning to base came out 1.7% <b>worse</b> (t = 2.39): it strips cover from the area the unit was heading back to.'],
  ['Mass casualty', 'Clustered casualties, 12 units all available, 200 paired replications per size. P1 mean response under each rule, and the change in the priority-weighted objective.',
    table(['scenario', 'optimal', 'greedy', 'P1 change', 'objective'], T3, (i, j) => j === 3 && i < 3),
    'This is where the Hungarian algorithm earns its keep. With 12 casualties it reaches the <b>most critical patients in 11.4 minutes instead of 20.0</b>. At 16 casualties against 12 units the gain collapses — the binding constraint is no longer allocation but capacity.'],
  ['Where units wait', 'p-median siting over 56 candidate standby posts, solved by greedy construction then Teitz–Bart swap search. Expected travel time to a call, in minutes, from hospital bases against optimised posts.',
    table(['posts', 'at hospitals', 'optimised', '≤ 8 min cover', 'change'], T4, (i, j) => j === 2 || j === 4),
    'Moving the same eight ambulances to optimised standby posts lifts 8-minute demand coverage from <b>74% to 93%</b>. Run end-to-end against identical call streams it cut mean response by <b>1.38 min (11.0%, t = −6.04)</b> and raised on-target responses by <b>9.7 percentage points</b> — with no extra vehicle, crew or cedi. This is the largest effect in the study, and the cheapest.'],
  ['Capacity is a cliff', 'Mean response against call rate, 8 units, optimal assignment. Offered load is the share of fleet-hours the calls consume.',
    table(['calls/hour', 'load', 'mean', 'p90', '≤ 8 min'], T5, (i, j) => i < 2 && j > 1),
    'Between 6 and 9 calls an hour the mean response goes from <b>12.4 to 74.5 minutes</b>. Nothing in the dispatch logic can hold that line: past roughly 88% offered load the queue grows faster than the fleet can clear it, and the only remaining levers are more units or shorter hospital turnaround.'],
].map(([h, sub, tbl, verdict]) =>
  '<div class="card"><div class="head"><h2>' + h + '</h2><p>' + sub + '</p></div>' + tbl +
  '<div class="verdict">' + verdict + '</div></div>').join('');

/* ================= tabs + init ================= */
const tabs = [['t-dispatch', 'p-dispatch'], ['t-routing', 'p-routing'], ['t-blood', 'p-blood'], ['t-findings', 'p-findings']];
let routingDrawn = false, bloodDrawn = false;
for (const [tid, pid] of tabs) {
  document.getElementById(tid).addEventListener('click', () => {
    for (const [t2, p2] of tabs) {
      document.getElementById(t2).setAttribute('aria-selected', String(t2 === tid));
      document.getElementById(p2).hidden = p2 !== pid;
    }
    if (pid === 'p-routing' && !routingDrawn) { routingDrawn = true; runRouting(); }
    if (pid === 'p-blood' && !bloodDrawn) { bloodDrawn = true; newBatch(); newStock(1); renderBlood(); }
  });
}
document.getElementById('s-nodes').textContent = NET.nodes.length;
document.getElementById('s-edges').textContent = NET.edges.length;
rebuild();
/* open on a working state: run a few simulated hours before the first frame */
sim.stepTo(2.5 * 3600); simT = sim.t; renderAll();
