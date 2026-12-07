'use strict';
const G = require('../src/graph.js');
const A = require('../src/algos.js');

const net = G.loadNetworkSync();
const rnd = G.mulberry32(99);
const R = () => Math.floor(rnd() * net.n);
console.log(`Kumasi network: ${net.n} nodes, ${net.m} directed arcs (OpenStreetMap)\n`);

/* 0. the graph really is directed */
let asym = 0, pairs = 0, maxGap = 0;
for (let i = 0; i < 40; i++) {
  const s = R(), t = R();
  if (s === t) continue;
  const a = A.dijkstra(net, s, t).cost, b = A.dijkstra(net, t, s).cost;
  if (!isFinite(a) || !isFinite(b)) continue;
  pairs++;
  const rel = Math.abs(a - b) / Math.max(a, b);
  if (rel > 1e-9) asym++;
  maxGap = Math.max(maxGap, rel);
}
console.log('0. one-way streets make the graph asymmetric: d(s,t) != d(t,s) on ' +
  asym + ' of ' + pairs + ' pairs, largest gap ' + (100 * maxGap).toFixed(1) + '%' +
  (asym > 0 ? ' OK (a symmetric heuristic would be invalid here)' : ' — no asymmetry found'));

/* 1. every shortest-path algorithm agrees */
const alt = A.buildALT(net, 12);
const hALT = (u, t) => A.altH(alt, u, t);
let fail = 0, maxRel = 0;
for (let i = 0; i < 120; i++) {
  const s = R(), t = R();
  if (s === t) continue;
  const d = A.dijkstra(net, s, t).cost;
  const g = A.astarH(net, s, t, net.h).cost;
  const l = A.astarH(net, s, t, hALT).cost;
  const b = A.biDijkstra(net, s, t).cost;
  const rel = Math.max(Math.abs(d - g), Math.abs(d - l), Math.abs(d - b)) / Math.max(1, d);
  maxRel = Math.max(maxRel, rel);
  if (rel > 1e-9) { fail++; if (fail < 4) console.log('   MISMATCH', s, t, d, g, l, b); }
}
console.log('1. Dijkstra, A*, ALT A* and bidirectional agree on 120 random pairs — max relative deviation ' +
  maxRel.toExponential(2) + (fail ? ' FAIL' : ' OK'));

/* 2. both heuristics are admissible on the directed graph */
let worstGeo = -Infinity, worstAlt = -Infinity, checked = 0;
for (let i = 0; i < 25; i++) {
  const t = R();
  const { dist } = A.dijkstraAllTo(net, t);          // true d(u,t) for every u
  for (let u = 0; u < net.n; u += 37) {
    if (!isFinite(dist[u])) continue;
    checked++;
    worstGeo = Math.max(worstGeo, net.h(u, t) - dist[u]);
    worstAlt = Math.max(worstAlt, hALT(u, t) - dist[u]);
  }
}
console.log('2. admissibility over ' + checked.toLocaleString('en-US') + ' node-target pairs:');
console.log('     great-circle bound  max(h - true) = ' + worstGeo.toExponential(2) +
  (worstGeo <= 1e-9 ? ' OK' : ' FAIL'));
console.log('     ALT landmark bound  max(h - true) = ' + worstAlt.toExponential(2) +
  (worstAlt <= 1e-9 ? ' OK' : ' FAIL'));

/* 3. Hungarian is optimal */
function brute(c) {
  const n = c.length, m = c[0].length, used = new Array(m).fill(false);
  let best = Infinity;
  (function rec(i, acc) {
    if (acc >= best) return;
    if (i === n) { best = Math.min(best, acc); return; }
    for (let j = 0; j < m; j++) if (!used[j]) { used[j] = true; rec(i + 1, acc + c[i][j]); used[j] = false; }
  })(0, 0);
  return best;
}
let hFail = 0, gap = 0, gn = 0;
for (let t = 0; t < 400; t++) {
  const nr = 1 + Math.floor(rnd() * 6), nc = nr + Math.floor(rnd() * 3);
  const c = Array.from({ length: nr }, () => Array.from({ length: nc }, () => Math.round(rnd() * 100)));
  const hu = A.hungarian(c).cost, bf = brute(c);
  if (Math.abs(hu - bf) > 1e-9) hFail++;
  const gr = A.greedyAssign(c).cost;
  if (bf > 0) { gap += (gr - bf) / bf; gn++; }
}
console.log('3. Hungarian vs brute force on 400 random matrices: ' + (hFail ? hFail + ' FAILURES' : 'OK (optimal every time)'));
console.log('     greedy averaged ' + (100 * gap / gn).toFixed(1) + '% above optimal on those matrices');

/* 4. Hopcroft–Karp vs Kuhn */
function kuhn(adj, nR) {
  const mR = new Array(nR).fill(-1); let cnt = 0;
  const tryU = (u, seen) => {
    for (const v of adj[u]) {
      if (seen[v]) continue; seen[v] = 1;
      if (mR[v] === -1 || tryU(mR[v], seen)) { mR[v] = u; return true; }
    }
    return false;
  };
  for (let u = 0; u < adj.length; u++) if (tryU(u, new Uint8Array(nR))) cnt++;
  return cnt;
}
let hk = 0;
for (let t = 0; t < 200; t++) {
  const nL = 1 + Math.floor(rnd() * 9), nR = 1 + Math.floor(rnd() * 9);
  const adj = Array.from({ length: nL }, () => {
    const s = [];
    for (let v = 0; v < nR; v++) if (rnd() < 0.35) s.push(v);
    return s;
  });
  if (A.hopcroftKarp(adj, nR).matching !== kuhn(adj, nR)) hk++;
}
console.log('4. Hopcroft–Karp vs Kuhn on 200 random bipartite graphs: ' + (hk ? hk + ' FAILURES' : 'OK (same matching size)'));

/* 5. min-cost max-flow on a known instance */
{
  const f = new A.MCMF(4);
  f.addEdge(0, 1, 2, 1); f.addEdge(0, 2, 2, 5);
  f.addEdge(1, 3, 2, 1); f.addEdge(2, 3, 2, 1);
  const r = f.run(0, 3);
  console.log('5. min-cost max-flow tiny instance: flow=' + r.flow + ' cost=' + r.cost +
    (r.flow === 4 && Math.abs(r.cost - 16) < 1e-9 ? ' OK' : ' FAIL'));
}
