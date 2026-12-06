/* ============================================================
   KUMASI ROAD NETWORK — graph construction
   Landmark coordinates are hand-placed approximations of real
   Kumasi localities (not surveyed GIS data). Corridors follow
   the real arterial structure of the city. See defense doc.
   ============================================================ */

'use strict';

/* deterministic PRNG so every run is reproducible */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const R_EARTH_M = 6371008.8;
function haversine(aLat, aLng, bLat, bLng) {
  const p = Math.PI / 180;
  const dLat = (bLat - aLat) * p, dLng = (bLng - aLng) * p;
  const s = Math.sin(dLat / 2) ** 2 +
            Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.sqrt(s));
}

/* ---------- road classes: free-flow speeds (km/h) ---------- */
const ROAD_CLASS = {
  highway:   { speed: 65, width: 3.1, label: 'Highway / ring' },
  arterial:  { speed: 42, width: 2.2, label: 'Arterial' },
  collector: { speed: 27, width: 1.3, label: 'Collector' },
  local:     { speed: 18, width: 0.7, label: 'Local' },
};
const V_MAX_MPS = 65 / 3.6;   // used by the A* heuristic (admissibility bound)

/* ---------- landmarks ---------- */
/* kind: hub = major junction/locality, hosp = receiving facility */
const LANDMARKS = [
  // --- core ---
  ['kejetia',    'Kejetia',              6.6968, -1.6208, 'hub'],
  ['adum',       'Adum',                 6.6917, -1.6220, 'hub'],
  ['asafo',      'Asafo',                6.6889, -1.6133, 'hub'],
  ['amakom',     'Amakom',               6.6872, -1.6042, 'hub'],
  ['aboabo',     'Aboabo',               6.6960, -1.6020, 'hub'],
  ['danyame',    'Danyame',              6.6850, -1.6260, 'hub'],
  ['nhyiaeso',   'Nhyiaeso',             6.6810, -1.6300, 'hub'],
  // --- north ---
  ['manhyia',    'Manhyia',              6.7050, -1.6150, 'hub'],
  ['dichemso',   'Dichemso',             6.7090, -1.6080, 'hub'],
  ['asawase',    'Asawase',              6.7080, -1.5950, 'hub'],
  ['moshiezongo','Moshie Zongo',         6.7100, -1.6020, 'hub'],
  ['tafo',       'Tafo',                 6.7230, -1.6080, 'hub'],
  ['pankrono',   'Pankrono',             6.7420, -1.6180, 'hub'],
  ['buokrom',    'Buokrom',              6.7250, -1.5900, 'hub'],
  ['airport',    'Kumasi Airport',       6.7147, -1.5903, 'hub'],
  ['maakro',     'Maakro',               6.7350, -1.6300, 'hub'],
  ['kenyase',    'Kenyase',              6.7500, -1.6100, 'hub'],
  ['ohwimase',   'Ohwimase',             6.7300, -1.6450, 'hub'],
  // --- west ---
  ['bantama',    'Bantama',              6.7010, -1.6330, 'hub'],
  ['suame',      'Suame Magazine',       6.7140, -1.6330, 'hub'],
  ['breman',     'Breman',               6.7180, -1.6500, 'hub'],
  ['bohyen',     'Bohyen',               6.7060, -1.6600, 'hub'],
  ['sofoline',   'Sofoline',             6.6930, -1.6480, 'hub'],
  ['tanoso',     'Tanoso',               6.6950, -1.6680, 'hub'],
  ['abuakwa',    'Abuakwa',              6.6990, -1.6860, 'hub'],
  ['asuoyeboa',  'Asuoyeboa',            6.6880, -1.6620, 'hub'],
  ['apatrapa_x', 'Apatrapa',             6.7000, -1.6720, 'hub'],
  ['kwadaso',    'Kwadaso',              6.6830, -1.6560, 'hub'],
  ['patasi',     'Patasi',               6.6760, -1.6540, 'hub'],
  ['atasomanso', 'Atasomanso',           6.6700, -1.6500, 'hub'],
  ['santasi',    'Santasi',              6.6600, -1.6430, 'hub'],
  ['daban',      'Daban',                6.6450, -1.6350, 'hub'],
  ['ahodwo',     'Ahodwo',               6.6730, -1.6340, 'hub'],
  // --- south ---
  ['adiebeba',   'Adiebeba',             6.6680, -1.6220, 'hub'],
  ['kaase',      'Kaase',                6.6650, -1.6160, 'hub'],
  ['gyinyase',   'Gyinyase',             6.6560, -1.6200, 'hub'],
  ['ahinsan',    'Ahinsan',              6.6620, -1.6080, 'hub'],
  ['chirapatre', 'Chirapatre',           6.6450, -1.6020, 'hub'],
  ['atonsu',     'Atonsu',               6.6546, -1.5906, 'hub'],
  ['asokwa',     'Asokwa',               6.6703, -1.5983, 'hub'],
  // --- east ---
  ['oforikrom',  'Oforikrom',            6.6811, -1.5861, 'hub'],
  ['bomso',      'Bomso',                6.6805, -1.5779, 'hub'],
  ['knust',      'KNUST Campus',         6.6745, -1.5716, 'hub'],
  ['ayeduase',   'Ayeduase',             6.6803, -1.5631, 'hub'],
  ['kotei',      'Kotei',                6.6872, -1.5556, 'hub'],
  ['deduako',    'Deduako',              6.6900, -1.5480, 'hub'],
  ['boadi',      'Boadi',                6.6680, -1.5450, 'hub'],
  ['emena',      'Emena',                6.6530, -1.5300, 'hub'],
  ['fumesua',    'Fumesua',              6.7060, -1.5250, 'hub'],

  // --- receiving facilities / ambulance bases ---
  ['kath',       'Komfo Anokye Teaching Hospital', 6.6975, -1.6305, 'hosp'],
  ['manhyia_h',  'Manhyia District Hospital',      6.7062, -1.6168, 'hosp'],
  ['suntreso',   'Suntreso Govt Hospital',         6.6980, -1.6420, 'hosp'],
  ['tafo_h',     'Tafo Govt Hospital',             6.7220, -1.6092, 'hosp'],
  ['knust_h',    'KNUST University Hospital',      6.6775, -1.5730, 'hosp'],
  ['south_h',    'Kumasi South Hospital',          6.6540, -1.6040, 'hosp'],
  ['asokwa_h',   'Asokwa SDA Hospital',            6.6760, -1.5990, 'hosp'],
];

/* ---------- corridors: ordered chains of landmarks ---------- */
const CORRIDORS = [
  // inner ring / central spine
  { cls: 'arterial', path: ['kejetia','adum','asafo','amakom','aboabo','kejetia'] },
  { cls: 'arterial', path: ['adum','danyame','nhyiaeso','ahodwo'] },
  { cls: 'arterial', path: ['kejetia','bantama','kath'] },
  { cls: 'collector',path: ['kath','suntreso','sofoline'] },
  { cls: 'arterial', path: ['kejetia','manhyia','manhyia_h','dichemso'] },
  { cls: 'collector',path: ['manhyia','moshiezongo','asawase','airport'] },
  { cls: 'arterial', path: ['dichemso','tafo','tafo_h','pankrono','kenyase'] },
  { cls: 'collector',path: ['tafo','buokrom','airport'] },
  // Offinso / Sunyani road (north-west)
  { cls: 'highway',  path: ['bantama','suame','maakro','kenyase'] },
  { cls: 'collector',path: ['suame','breman','ohwimase','maakro'] },
  { cls: 'collector',path: ['breman','bohyen','tanoso'] },
  // Sunyani road west
  { cls: 'highway',  path: ['sofoline','tanoso','abuakwa'] },
  { cls: 'arterial', path: ['sofoline','asuoyeboa','abuakwa'] },
  { cls: 'collector',path: ['asuoyeboa','kwadaso','patasi','atasomanso','santasi'] },
  { cls: 'arterial', path: ['nhyiaeso','ahodwo','santasi','daban'] },
  // Lake road / south
  { cls: 'arterial', path: ['ahodwo','adiebeba','kaase','gyinyase','daban'] },
  { cls: 'arterial', path: ['kaase','ahinsan','south_h','chirapatre'] },
  { cls: 'arterial', path: ['amakom','asokwa','asokwa_h','atonsu','chirapatre'] },
  { cls: 'collector',path: ['asokwa','ahinsan'] },
  // Accra road east
  { cls: 'highway',  path: ['amakom','oforikrom','bomso','knust_h','knust','ayeduase','kotei','deduako','fumesua'] },
  { cls: 'collector',path: ['oforikrom','asokwa'] },
  { cls: 'collector',path: ['knust','boadi','emena'] },
  { cls: 'collector',path: ['emena','fumesua'] },
  { cls: 'collector',path: ['kotei','boadi'] },
  { cls: 'collector',path: ['airport','fumesua'] },
  { cls: 'collector',path: ['atonsu','boadi'] },
  // outer ring fragments
  { cls: 'highway',  path: ['santasi','daban','chirapatre'] },
  { cls: 'collector',path: ['pankrono','kenyase'] },
  { cls: 'collector',path: ['suame','bantama'] },
  { cls: 'local',    path: ['adum','kath'] },
  { cls: 'local',    path: ['asafo','kaase'] },
  { cls: 'local',    path: ['aboabo','asokwa'] },
  { cls: 'local',    path: ['moshiezongo','dichemso'] },
  { cls: 'local',    path: ['knust','bomso'] },
  { cls: 'local',    path: ['tanoso','asuoyeboa'] },
  // --- added cross-links: give the city genuine route alternatives ---
  { cls: 'collector',path: ['danyame','adiebeba'] },
  { cls: 'collector',path: ['nhyiaeso','atasomanso'] },
  { cls: 'collector',path: ['sofoline','bantama'] },
  { cls: 'collector',path: ['suntreso','bantama'] },
  { cls: 'collector',path: ['kwadaso','sofoline'] },
  { cls: 'collector',path: ['santasi','gyinyase'] },
  { cls: 'collector',path: ['daban','chirapatre'] },
  { cls: 'collector',path: ['atonsu','ahinsan'] },
  { cls: 'collector',path: ['oforikrom','amakom'] },
  { cls: 'collector',path: ['bomso','asokwa_h'] },
  { cls: 'collector',path: ['ayeduase','knust_h'] },
  { cls: 'collector',path: ['kotei','deduako'] },
  { cls: 'collector',path: ['airport','asawase'] },
  { cls: 'collector',path: ['buokrom','asawase'] },
  { cls: 'collector',path: ['pankrono','maakro'] },
  { cls: 'collector',path: ['ohwimase','breman'] },
  { cls: 'collector',path: ['bohyen','apatrapa_x'] },
  { cls: 'collector',path: ['apatrapa_x','abuakwa'] },
  { cls: 'local',    path: ['tafo_h','buokrom'] },
  { cls: 'local',    path: ['manhyia_h','moshiezongo'] },
  { cls: 'local',    path: ['south_h','gyinyase'] },
  { cls: 'local',    path: ['adiebeba','kaase'] },
  { cls: 'local',    path: ['patasi','kwadaso'] },
  { cls: 'local',    path: ['emena','boadi'] },
];

const SEG_TARGET_M = 190;   // densification spacing

function buildNetwork(seed = 20261207) {
  const rnd = mulberry32(seed);
  const nodes = [];
  const index = new Map();      // id -> node index

  function addNode(id, name, lat, lng, kind) {
    if (index.has(id)) return index.get(id);
    const i = nodes.length;
    nodes.push({ i, id, name, lat, lng, kind, adj: [] });
    index.set(id, i);
    return i;
  }

  for (const [id, name, lat, lng, kind] of LANDMARKS) addNode(id, name, lat, lng, kind);

  const edges = [];
  function addEdge(a, b, cls) {
    const A = nodes[a], B = nodes[b];
    const dist = haversine(A.lat, A.lng, B.lat, B.lng);
    if (dist < 1) return;
    // congestion: heavier toward the city core, plus a stable per-edge quirk
    const midLat = (A.lat + B.lat) / 2, midLng = (A.lng + B.lng) / 2;
    const dCore = haversine(midLat, midLng, 6.6930, -1.6230);
    const coreLoad = 1 + 0.85 * Math.exp(-dCore / 2600);     // up to ~1.85x slower downtown
    const quirk = 1 + 0.30 * rnd();   // congestion only ever slows traffic
    const base = ROAD_CLASS[cls].speed / 3.6;                 // m/s free-flow
    const e = {
      k: edges.length, a, b, cls, dist,
      base,                                                   // free-flow speed m/s
      load: coreLoad * quirk,                                 // static congestion factor
    };
    edges.push(e);
    A.adj.push(e.k);
    B.adj.push(e.k);
  }

  // densify each corridor segment into intermediate nodes
  let synth = 0;
  for (const corr of CORRIDORS) {
    for (let s = 0; s < corr.path.length - 1; s++) {
      const aId = corr.path[s], bId = corr.path[s + 1];
      if (!index.has(aId) || !index.has(bId)) throw new Error('unknown landmark ' + aId + '/' + bId);
      const A = nodes[index.get(aId)], B = nodes[index.get(bId)];
      const d = haversine(A.lat, A.lng, B.lat, B.lng);
      const k = Math.max(1, Math.round(d / SEG_TARGET_M));
      let prev = A.i;
      for (let t = 1; t < k; t++) {
        const f = t / k;
        // slight lateral jitter so roads bend like real ones instead of ruler-straight
        const nx = (B.lng - A.lng), ny = (B.lat - A.lat);
        const nrm = Math.hypot(nx, ny) || 1;
        const bend = Math.sin(Math.PI * f) * (rnd() - 0.5) * 0.035 * nrm;
        const lat = A.lat + ny * f + (nx / nrm) * bend;
        const lng = A.lng + nx * f - (ny / nrm) * bend;
        const id = 'n' + (synth++);
        const idx = addNode(id, '', lat, lng, 'road');
        addEdge(prev, idx, corr.cls);
        prev = idx;
      }
      addEdge(prev, B.i, corr.cls);
    }
  }

  /* Cross-streets: join nodes that sit close together on different
     corridors, the way side roads link parallel routes in a real city.
     Capped per node so the result stays a street network, not a mesh. */
  {
    const CELL = 0.0035, R = 330, MAX_EXTRA = 2;
    const grid = new Map();
    const key = (la, lo) => Math.floor(la / CELL) + ':' + Math.floor(lo / CELL);
    nodes.forEach(n => {
      const k = key(n.lat, n.lng);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(n.i);
    });
    const extra = new Int8Array(nodes.length);
    const linked = (a, b) => nodes[a].adj.some(ek => edges[ek].a === b || edges[ek].b === b);
    for (let i = 0; i < nodes.length; i++) {
      if (extra[i] >= MAX_EXTRA) continue;
      const n = nodes[i];
      const ci = Math.floor(n.lat / CELL), cj = Math.floor(n.lng / CELL);
      const near = [];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const b = grid.get((ci + di) + ':' + (cj + dj));
        if (b) for (const j of b) if (j > i) near.push(j);
      }
      near.sort((a, b) => haversine(n.lat, n.lng, nodes[a].lat, nodes[a].lng) -
                          haversine(n.lat, n.lng, nodes[b].lat, nodes[b].lng));
      for (const j of near) {
        if (extra[i] >= MAX_EXTRA) break;
        if (extra[j] >= MAX_EXTRA) continue;
        const d = haversine(n.lat, n.lng, nodes[j].lat, nodes[j].lng);
        if (d < 80 || d > R) continue;
        if (linked(i, j)) continue;
        addEdge(i, j, 'local');
        extra[i]++; extra[j]++;
      }
    }
  }

  /* Derive the heuristic's speed bound from the network itself, so
     admissibility holds by construction whatever the parameters are. */
  let vMax = 0;
  for (const e of edges) vMax = Math.max(vMax, e.base / e.load);

  const net = { nodes, edges, index, V_MAX_MPS: vMax, ROAD_CLASS, seed };
  net.hospitals = nodes.filter(n => n.kind === 'hosp').map(n => n.i);
  net.hubs      = nodes.filter(n => n.kind === 'hub').map(n => n.i);
  net.other = (e, from) => (e.a === from ? e.b : e.a);
  net.cost = (e, surge = 1) => e.dist * (e.load * Math.max(1, surge)) / e.base;
  net.h = (from, goal) => haversine(nodes[from].lat, nodes[from].lng, nodes[goal].lat, nodes[goal].lng) / vMax;
  return net;
}

/* connectivity check (BFS over the undirected graph) */
function connectedComponents(net) {
  const seen = new Int8Array(net.nodes.length);
  const comps = [];
  for (let s = 0; s < net.nodes.length; s++) {
    if (seen[s]) continue;
    let q = [s], size = 0; seen[s] = 1;
    while (q.length) {
      const nx = [];
      for (const u of q) {
        size++;
        for (const ek of net.nodes[u].adj) {
          const v = net.other(net.edges[ek], u);
          if (!seen[v]) { seen[v] = 1; nx.push(v); }
        }
      }
      q = nx;
    }
    comps.push(size);
  }
  return comps.sort((x, y) => y - x);
}

if (typeof module !== 'undefined') module.exports = { buildNetwork, connectedComponents, haversine, mulberry32, ROAD_CLASS, LANDMARKS };
