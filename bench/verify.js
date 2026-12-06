'use strict';
const { buildNetwork, mulberry32 } = require('../src/graph.js');
const A = require('../src/algos.js');

const net = buildNetwork();
const rnd = mulberry32(99);
const N = net.nodes.length;
let fail = 0;

/* ---- 1. shortest-path agreement ---- */
let maxRel = 0;
for (let t = 0; t < 300; t++) {
  const s = Math.floor(rnd() * N), g = Math.floor(rnd() * N);
  if (s === g) continue;
  const d = A.dijkstra(net, s, g).cost;
  const a = A.astar(net, s, g).cost;
  const b = A.biDijkstra(net, s, g).cost;
  const rel = Math.max(Math.abs(d - a), Math.abs(d - b)) / Math.max(1, d);
  maxRel = Math.max(maxRel, rel);
  if (rel > 1e-9) { fail++; if (fail < 4) console.log('MISMATCH', s, g, d, a, b); }
}
console.log('1. path agreement over 300 random pairs — max relative deviation:', maxRel.toExponential(2), fail ? 'FAIL' : 'OK');

/* ---- 2. heuristic admissibility, empirically ---- */
let worst = 0;
for (let t = 0; t < 60; t++) {
  const g = Math.floor(rnd() * N);
  const { dist } = A.dijkstraAll(net, g);
  for (let u = 0; u < N; u += 7) {
    if (!isFinite(dist[u])) continue;
    const h = net.h(u, g);
    worst = Math.max(worst, h - dist[u]);      // must stay <= 0
  }
}
console.log('2. admissibility check  max(h - true) =', worst.toExponential(2), worst <= 1e-9 ? 'OK (never overestimates)' : 'FAIL');

/* ---- 3. Hungarian vs brute force ---- */
function brute(c) {
  const n = c.length, m = c[0].length, used = new Array(m).fill(false);
  let best = Infinity;
  (function rec(i, acc) {
    if (acc >= best) return;
    if (i === n) { best = Math.min(best, acc); return; }
    for (let j = 0; j < m; j++) if (!used[j]) { used[j] = true; rec(i + 1, acc + c[i][j]); used[j] = false; }
    if (m < n) rec(i + 1, acc);
  })(0, 0);
  return best;
}
let hFail = 0, gapSum = 0, gapN = 0;
for (let t = 0; t < 400; t++) {
  const n = 1 + Math.floor(rnd() * 6), m = 1 + Math.floor(rnd() * 6);
  if (n > m) continue;
  const c = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.round(rnd() * 100)));
  const hu = A.hungarian(c).cost, bf = brute(c);
  if (Math.abs(hu - bf) > 1e-9) { hFail++; if (hFail < 3) console.log('HUNG MISMATCH', hu, bf, JSON.stringify(c)); }
  const gr = A.greedyAssign(c).cost;
  if (bf > 0) { gapSum += (gr - bf) / bf; gapN++; }
}
console.log('3. Hungarian vs brute force on 400 random matrices:', hFail ? hFail + ' FAILURES' : 'OK (optimal every time)');
console.log('   greedy baseline was on average', (100 * gapSum / gapN).toFixed(1) + '% above optimal on those matrices');

/* ---- 4. Hopcroft–Karp vs simple Kuhn ---- */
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
let hkFail = 0;
for (let t = 0; t < 200; t++) {
  const nL = 1 + Math.floor(rnd() * 9), nR = 1 + Math.floor(rnd() * 9);
  const adj = Array.from({ length: nL }, () => {
    const s = [];
    for (let v = 0; v < nR; v++) if (rnd() < 0.35) s.push(v);
    return s;
  });
  const hk = A.hopcroftKarp(adj, nR).matching;
  const kn = kuhn(adj, nR);
  if (hk !== kn) { hkFail++; if (hkFail < 3) console.log('HK MISMATCH', hk, kn); }
}
console.log('4. Hopcroft–Karp vs Kuhn on 200 random bipartite graphs:', hkFail ? hkFail + ' FAILURES' : 'OK (same matching size)');

/* ---- 5. MCMF sanity: a tiny known instance ---- */
{
  const f = new A.MCMF(4);
  f.addEdge(0, 1, 2, 1); f.addEdge(0, 2, 2, 5);
  f.addEdge(1, 3, 2, 1); f.addEdge(2, 3, 2, 1);
  const r = f.run(0, 3);
  const ok = r.flow === 4 && Math.abs(r.cost - (2 * 2 + 2 * 6)) < 1e-9;
  console.log('5. min-cost max-flow tiny instance: flow=' + r.flow + ' cost=' + r.cost, ok ? 'OK' : 'FAIL (expected flow 4, cost 16)');
}
