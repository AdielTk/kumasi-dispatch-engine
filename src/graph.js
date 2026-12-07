/* ============================================================
   KUMASI ROAD NETWORK — real OpenStreetMap geometry
   Data: OpenStreetMap contributors, ODbL. Extracted from the
   Ghana road dataset in github.com/Eselase-Noble/ghmap and
   reduced to the Kumasi Metropolitan Area by
   tools/build-kumasi-network.py.

   The graph is DIRECTED: one-way streets are real here, which
   changes what the search algorithms are allowed to assume.
   ============================================================ */
'use strict';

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

/* City centre (Kejetia / Adum), used for the congestion gradient */
const CENTRE = { lat: 6.6960, lng: -1.6180 };

/* Receiving facilities. Coordinates are best-available approximations
   and are snapped to the nearest real road node at load time. */
const FACILITIES = [
  ['kath',      'Komfo Anokye Teaching Hospital', 6.6977, -1.6306],
  ['manhyia_h', 'Manhyia District Hospital',      6.7073, -1.6163],
  ['suntreso',  'Suntreso Govt Hospital',         6.6977, -1.6424],
  ['tafo_h',    'Tafo Govt Hospital',             6.7227, -1.6093],
  ['knust_h',   'KNUST University Hospital',      6.6779, -1.5726],
  ['south_h',   'Kumasi South Hospital',          6.6565, -1.6054],
  ['asokwa_h',  'Asokwa SDA Hospital',            6.6766, -1.5992],
];

/* Named localities we want as candidate standby posts and map labels.
   Matched against real OSM place names in the data. */
const POST_CANDIDATES = [
  'Adum', 'Bantama', 'Asokwa', 'Suame', 'Tafo', 'Manhyia', 'Oforikrom',
  'Santasi', 'Sofoline', 'Kwadaso', 'Atonsu', 'Abuakwa', 'Asawase',
  'Dichemso', 'Ahinsan', 'Aboabo', 'Amakom', 'Patasi', 'Ayeduase',
  'Bomso', 'Kotei', 'Boadi', 'Chirapatre', 'Daban', 'Ahodwo', 'Nhyiaeso',
  'Adiebeba', 'Kaase', 'Buokrom', 'Pankrono', 'Breman', 'Tanoso',
  'Asuoyeboa', 'Atasomanso', 'Gyinyase', 'Fumesua', 'Emena', 'Deduako',
  'Moshie Zongo', 'Dakodwom', 'Krofrom', 'Asafo', 'Danyame', 'Adoato',
];

function buildNetwork(data) {
  const { lat: dlat, lng: dlng, arcs, names, geom, places, meta } = data;
  const n = dlat.length, m = arcs.length;
  const lat = Float64Array.from(dlat), lng = Float64Array.from(dlng);
  const speed = meta.speedKmh, classes = meta.roadClasses;

  /* ---- arc arrays ---- */
  const aFrom = new Int32Array(m), aTo = new Int32Array(m);
  const aLen = new Float64Array(m), aCls = new Uint8Array(m);
  const aName = new Int32Array(m), aGeom = new Int32Array(m), aRev = new Uint8Array(m);
  const aTime = new Float64Array(m);          // seconds at surge 1
  for (let k = 0; k < m; k++) {
    const e = arcs[k];
    aFrom[k] = e[0]; aTo[k] = e[1]; aLen[k] = e[2]; aCls[k] = e[3];
    aName[k] = e[4]; aGeom[k] = e[5]; aRev[k] = e[6];
    const v = (speed[classes[e[3]]] || 25) / 3.6;             // m/s free flow
    /* congestion rises toward the city centre */
    const mLat = (lat[e[0]] + lat[e[1]]) / 2, mLng = (lng[e[0]] + lng[e[1]]) / 2;
    const dCore = haversine(mLat, mLng, CENTRE.lat, CENTRE.lng);
    const load = 1 + 0.85 * Math.exp(-dCore / 2600);
    aTime[k] = e[2] * load / v;
  }

  /* ---- forward CSR ---- */
  const fOff = new Int32Array(n + 1);
  for (let k = 0; k < m; k++) fOff[aFrom[k] + 1]++;
  for (let i = 0; i < n; i++) fOff[i + 1] += fOff[i];
  const fArc = new Int32Array(m);
  {
    const cur = Int32Array.from(fOff.subarray(0, n));
    for (let k = 0; k < m; k++) fArc[cur[aFrom[k]]++] = k;
  }
  /* ---- backward CSR (arcs entering a node) ---- */
  const bOff = new Int32Array(n + 1);
  for (let k = 0; k < m; k++) bOff[aTo[k] + 1]++;
  for (let i = 0; i < n; i++) bOff[i + 1] += bOff[i];
  const bArc = new Int32Array(m);
  {
    const cur = Int32Array.from(bOff.subarray(0, n));
    for (let k = 0; k < m; k++) bArc[cur[aTo[k]]++] = k;
  }

  /* speed bound for the geometric heuristic, derived from the network */
  let vMax = 0;
  for (let k = 0; k < m; k++) { const v = aLen[k] / aTime[k]; if (v > vMax) vMax = v; }

  const net = {
    n, m, lat, lng, names, geom, meta, classes,
    aFrom, aTo, aLen, aCls, aName, aGeom, aRev, aTime,
    fOff, fArc, bOff, bArc, vMax,
    cost: (k, surge = 1) => aTime[k] * (surge > 1 ? surge : 1),
    h: (u, t) => haversine(lat[u], lng[u], lat[t], lng[t]) / vMax,
  };

  /* ---- snap facilities to the nearest road node ---- */
  function nearest(la, lo) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const dy = lat[i] - la, dx = (lng[i] - lo) * 0.9932;
      const d = dy * dy + dx * dx;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  net.facilities = FACILITIES.map(([id, name, la, lo]) => {
    const node = nearest(la, lo);
    return { id, name, node, lat: lat[node], lng: lng[node],
             offsetM: Math.round(haversine(la, lo, lat[node], lng[node])) };
  });
  net.hospitals = net.facilities.map(f => f.node);

  /* ---- real OSM places ---- */
  net.places = places;
  const byName = new Map();
  for (const p of places) if (!byName.has(p.name)) byName.set(p.name, p);
  net.settlements = places.filter(p => p.kind !== 'street');
  net.postCandidates = [];
  for (const want of POST_CANDIDATES) {
    const p = byName.get(want);
    if (p) net.postCandidates.push({ name: p.name, node: p.node });
  }
  /* top up candidates with the largest settlements so the siting
     solver has a reasonable field to choose from */
  const have = new Set(net.postCandidates.map(p => p.node));
  for (const p of net.settlements) {
    if (net.postCandidates.length >= 60) break;
    if (have.has(p.node)) continue;
    have.add(p.node); net.postCandidates.push({ name: p.name, node: p.node });
  }
  for (const f of net.facilities) if (!have.has(f.node)) {
    have.add(f.node); net.postCandidates.push({ name: f.name, node: f.node });
  }
  return net;
}

/* the shape points of one arc, in travel order, as [lat, lng] pairs */
function arcPoints(net, k) {
  const g = net.geom[net.aGeom[k]];
  const out = [];
  if (net.aRev[k]) {
    for (let i = g.length - 2; i >= 0; i -= 2) out.push([g[i + 1], g[i]]);
  } else {
    for (let i = 0; i + 1 < g.length; i += 2) out.push([g[i + 1], g[i]]);
  }
  if (!out.length) out.push([net.lat[net.aFrom[k]], net.lng[net.aFrom[k]]],
                            [net.lat[net.aTo[k]], net.lng[net.aTo[k]]]);
  return out;
}

/* strongly connected check: every node reachable from node 0 and able to reach it */
function reachability(net, src = 0) {
  const fwd = new Uint8Array(net.n), bwd = new Uint8Array(net.n);
  const walk = (off, arcList, target, seen) => {
    let q = [src]; seen[src] = 1; let c = 1;
    while (q.length) {
      const nx = [];
      for (const u of q) for (let i = off[u]; i < off[u + 1]; i++) {
        const k = arcList[i], v = target[k];
        if (!seen[v]) { seen[v] = 1; c++; nx.push(v); }
      }
      q = nx;
    }
    return c;
  };
  const f = walk(net.fOff, net.fArc, net.aTo, fwd);
  const b = walk(net.bOff, net.bArc, net.aFrom, bwd);
  return { forward: f, backward: b, total: net.n };
}

if (typeof module !== 'undefined') {
  module.exports = { buildNetwork, reachability, arcPoints, haversine, mulberry32, CENTRE, FACILITIES };
  module.exports.loadNetworkSync = function (p) {
    const fs = require('fs'), path = require('path');
    const file = p || path.join(__dirname, '..', 'data', 'kumasi-network.json');
    return buildNetwork(JSON.parse(fs.readFileSync(file, 'utf8')));
  };
}
