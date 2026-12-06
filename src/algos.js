/* ============================================================
   ALGORITHM CORE
   Binary heap · Dijkstra · A* · bidirectional Dijkstra ·
   Hungarian (Kuhn–Munkres) · Hopcroft–Karp · min-cost max-flow
   All index-based, no object allocation in hot loops.
   ============================================================ */
'use strict';

/* ---------- binary min-heap with decrease-key -------------- */
class MinHeap {
  constructor(n) {
    this.key = new Float64Array(n + 1);
    this.item = new Int32Array(n + 1);
    this.pos = new Int32Array(n).fill(-1);   // item -> heap slot
    this.size = 0;
  }
  get length() { return this.size; }
  push(item, key) {
    const p = this.pos[item];
    if (p !== -1) { if (key < this.key[p]) { this.key[p] = key; this._up(p); } return; }
    const i = ++this.size;
    this.key[i] = key; this.item[i] = item; this.pos[item] = i;
    this._up(i);
  }
  pop() {
    const top = this.item[1];
    this.pos[top] = -1;
    if (this.size > 1) {
      this.key[1] = this.key[this.size]; this.item[1] = this.item[this.size];
      this.pos[this.item[1]] = 1; this.size--; this._down(1);
    } else this.size--;
    return top;
  }
  _up(i) {
    const k = this.key[i], it = this.item[i];
    while (i > 1) {
      const p = i >> 1;
      if (this.key[p] <= k) break;
      this.key[i] = this.key[p]; this.item[i] = this.item[p]; this.pos[this.item[i]] = i;
      i = p;
    }
    this.key[i] = k; this.item[i] = it; this.pos[it] = i;
  }
  _down(i) {
    const k = this.key[i], it = this.item[i], n = this.size;
    for (;;) {
      let c = i << 1;
      if (c > n) break;
      if (c + 1 <= n && this.key[c + 1] < this.key[c]) c++;
      if (this.key[c] >= k) break;
      this.key[i] = this.key[c]; this.item[i] = this.item[c]; this.pos[this.item[i]] = i;
      i = c;
    }
    this.key[i] = k; this.item[i] = it; this.pos[it] = i;
  }
}

const INF = Infinity;

/* ---------- Dijkstra (one-to-one, early exit) --------------- */
function dijkstra(net, src, goal, surge = 1) {
  const N = net.nodes.length;
  const dist = new Float64Array(N).fill(INF);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const pq = new MinHeap(N);
  let expanded = 0, pushes = 0;
  dist[src] = 0; pq.push(src, 0); pushes++;
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    if (u === goal) break;
    const du = dist[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      if (done[v]) continue;
      const nd = du + net.cost(e, surge);
      if (nd < dist[v]) { dist[v] = nd; prevE[v] = ek; pq.push(v, nd); pushes++; }
    }
  }
  return { cost: dist[goal], dist, prevE, expanded, pushes };
}

/* ---------- Dijkstra one-to-all (for ETA tables) ------------ */
function dijkstraAll(net, src, surge = 1) {
  const N = net.nodes.length;
  const dist = new Float64Array(N).fill(INF);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const pq = new MinHeap(N);
  dist[src] = 0; pq.push(src, 0);
  let expanded = 0;
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    const du = dist[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      if (done[v]) continue;
      const nd = du + net.cost(e, surge);
      if (nd < dist[v]) { dist[v] = nd; prevE[v] = ek; pq.push(v, nd); }
    }
  }
  return { dist, prevE, expanded };
}

/* ---------- A* with haversine/V_MAX heuristic --------------
   h(u) = greatCircle(u, goal) / V_MAX
   Admissible: no edge is traversed faster than V_MAX and the
   great-circle distance never exceeds the road distance, so
   h(u) <= true remaining travel time. Also consistent.
   ----------------------------------------------------------- */
function astar(net, src, goal, surge = 1) {
  const N = net.nodes.length;
  const g = new Float64Array(N).fill(INF);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const pq = new MinHeap(N);
  let expanded = 0, pushes = 0;
  g[src] = 0; pq.push(src, net.h(src, goal)); pushes++;
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    if (u === goal) break;
    const gu = g[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      if (done[v]) continue;
      const ng = gu + net.cost(e, surge);
      if (ng < g[v]) { g[v] = ng; prevE[v] = ek; pq.push(v, ng + net.h(v, goal)); pushes++; }
    }
  }
  return { cost: g[goal], dist: g, prevE, expanded, pushes };
}

/* A* that records the order nodes were settled, for the UI animation */
function astarTraced(net, src, goal, surge = 1) {
  const r = astarInternal(net, src, goal, surge, true);
  return r;
}
function astarInternal(net, src, goal, surge, trace) {
  const N = net.nodes.length;
  const g = new Float64Array(N).fill(INF);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const pq = new MinHeap(N);
  const order = trace ? [] : null;
  let expanded = 0;
  g[src] = 0; pq.push(src, net.h(src, goal));
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    if (trace) order.push(u);
    if (u === goal) break;
    const gu = g[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      if (done[v]) continue;
      const ng = gu + net.cost(e, surge);
      if (ng < g[v]) { g[v] = ng; prevE[v] = ek; pq.push(v, ng + net.h(v, goal)); }
    }
  }
  return { cost: g[goal], prevE, expanded, order };
}

/* ---------- bidirectional Dijkstra -------------------------
   Stops when topF + topB >= mu (best path found so far).
   ----------------------------------------------------------- */
function biDijkstra(net, src, goal, surge = 1) {
  if (src === goal) return { cost: 0, expanded: 1, meet: src, prevF: null, prevB: null };
  const N = net.nodes.length;
  const dF = new Float64Array(N).fill(INF), dB = new Float64Array(N).fill(INF);
  const pF = new Int32Array(N).fill(-1), pB = new Int32Array(N).fill(-1);
  const sF = new Uint8Array(N), sB = new Uint8Array(N);
  const qF = new MinHeap(N), qB = new MinHeap(N);
  dF[src] = 0; qF.push(src, 0);
  dB[goal] = 0; qB.push(goal, 0);
  let mu = INF, meet = -1, expanded = 0;
  let topF = 0, topB = 0;
  while (qF.length && qB.length) {
    if (topF + topB >= mu) break;
    const forward = qF.length <= qB.length;   // expand the smaller frontier
    const q = forward ? qF : qB;
    const d = forward ? dF : dB, s = forward ? sF : sB, p = forward ? pF : pB;
    const od = forward ? dB : dF, os = forward ? sB : sF;
    const u = q.pop();
    if (s[u]) continue;
    s[u] = 1; expanded++;
    if (forward) topF = d[u]; else topB = d[u];
    const du = d[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      const nd = du + net.cost(e, surge);
      if (nd < d[v]) { d[v] = nd; p[v] = ek; q.push(v, nd); }
      if (os[v] && d[v] + od[v] < mu) { mu = d[v] + od[v]; meet = v; }
    }
    if (os[u] && du + od[u] < mu) { mu = du + od[u]; meet = u; }
  }
  return { cost: mu, expanded, meet, prevF: pF, prevB: pB };
}

/* reconstruct a node path from a prevE array */
function pathFrom(net, prevE, src, goal) {
  const out = [];
  let u = goal, guard = 0;
  while (u !== src && guard++ < 1e6) {
    const ek = prevE[u];
    if (ek < 0) return null;
    out.push(u);
    const e = net.edges[ek];
    u = e.a === u ? e.b : e.a;
  }
  out.push(src);
  return out.reverse();
}

/* ============================================================
   HUNGARIAN ALGORITHM (Kuhn–Munkres), O(n^3)
   Rectangular: pads to a square with 0-cost dummies.
   Returns assignment of rows -> cols (or -1) and total cost.
   ============================================================ */
function hungarian(costIn) {
  const nR = costIn.length;
  if (nR === 0) return { rowToCol: [], cost: 0 };
  const nC = costIn[0].length;
  const n = Math.max(nR, nC);
  const BIG = 0;   // dummies cost 0 so they never distort real choices
  const a = [];
  for (let i = 0; i < n; i++) {
    const row = new Float64Array(n);
    for (let j = 0; j < n; j++) row[j] = (i < nR && j < nC) ? costIn[i][j] : BIG;
    a.push(row);
  }
  // u/v potentials, p = col -> row, way = parent col
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1).fill(0), way = new Int32Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(INF);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = INF, j1 = -1;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const rowToCol = new Array(nR).fill(-1);
  let total = 0;
  for (let j = 1; j <= n; j++) {
    const i = p[j] - 1, jj = j - 1;
    if (i < nR && jj < nC) { rowToCol[i] = jj; total += costIn[i][jj]; }
  }
  return { rowToCol, cost: total };
}

/* greedy baseline: repeatedly take the globally cheapest free pair */
function greedyAssign(cost) {
  const nR = cost.length; if (!nR) return { rowToCol: [], cost: 0 };
  const nC = cost[0].length;
  const rowToCol = new Array(nR).fill(-1);
  const usedC = new Uint8Array(nC), usedR = new Uint8Array(nR);
  let total = 0;
  const m = Math.min(nR, nC);
  for (let k = 0; k < m; k++) {
    let best = INF, bi = -1, bj = -1;
    for (let i = 0; i < nR; i++) {
      if (usedR[i]) continue;
      for (let j = 0; j < nC; j++) {
        if (usedC[j]) continue;
        if (cost[i][j] < best) { best = cost[i][j]; bi = i; bj = j; }
      }
    }
    if (bi < 0) break;
    usedR[bi] = 1; usedC[bj] = 1; rowToCol[bi] = bj; total += best;
  }
  return { rowToCol, cost: total };
}

/* first-come-first-served baseline: incident order, nearest free unit */
function fcfsAssign(cost) {
  const nR = cost.length; if (!nR) return { rowToCol: [], cost: 0 };
  const nC = cost[0].length;
  const rowToCol = new Array(nR).fill(-1);
  const usedC = new Uint8Array(nC);
  let total = 0;
  for (let j = 0; j < nC; j++) {
    // column = incident, taken in arrival order; pick nearest free ambulance row
    let best = INF, bi = -1;
    for (let i = 0; i < nR; i++) {
      if (rowToCol[i] !== -1) continue;
      if (cost[i][j] < best) { best = cost[i][j]; bi = i; }
    }
    if (bi >= 0) { rowToCol[bi] = j; usedC[j] = 1; total += best; }
  }
  return { rowToCol, cost: total };
}

/* ============================================================
   HOPCROFT–KARP: maximum cardinality bipartite matching
   adj: array over left vertices of arrays of right vertices
   ============================================================ */
function hopcroftKarp(adj, nRight) {
  const nL = adj.length;
  const matchL = new Int32Array(nL).fill(-1);
  const matchR = new Int32Array(nRight).fill(-1);
  const dist = new Int32Array(nL);
  let matching = 0, phases = 0;
  for (;;) {
    // BFS layering from free left vertices
    const q = [];
    for (let u = 0; u < nL; u++) {
      if (matchL[u] === -1) { dist[u] = 0; q.push(u); } else dist[u] = -1;
    }
    let found = false;
    for (let qi = 0; qi < q.length; qi++) {
      const u = q[qi];
      for (const v of adj[u]) {
        const w = matchR[v];
        if (w === -1) { found = true; }
        else if (dist[w] === -1) { dist[w] = dist[u] + 1; q.push(w); }
      }
    }
    if (!found) break;
    phases++;
    // DFS along layered graph
    const tryK = (u) => {
      for (const v of adj[u]) {
        const w = matchR[v];
        if (w === -1 || (dist[w] === dist[u] + 1 && tryK(w))) {
          matchL[u] = v; matchR[v] = u; return true;
        }
      }
      dist[u] = -1; return false;
    };
    for (let u = 0; u < nL; u++) if (matchL[u] === -1 && tryK(u)) matching++;
  }
  return { matchL, matchR, matching, phases };
}

/* ============================================================
   MIN-COST MAX-FLOW (SPFA / Bellman–Ford augmentation)
   Used for blood allocation: maximise units issued first,
   then minimise substitution waste + urgency penalty.
   ============================================================ */
class MCMF {
  constructor(n) {
    this.n = n; this.to = []; this.cap = []; this.cost = []; this.next = [];
    this.head = new Int32Array(n).fill(-1);
  }
  addEdge(u, v, cap, cost) {
    const e = this.to.length;
    this.to.push(v); this.cap.push(cap); this.cost.push(cost); this.next.push(this.head[u]); this.head[u] = e;
    this.to.push(u); this.cap.push(0);  this.cost.push(-cost); this.next.push(this.head[v]); this.head[v] = e + 1;
    return e;
  }
  run(s, t) {
    let flow = 0, cost = 0, iters = 0;
    const n = this.n;
    for (;;) {
      const dist = new Float64Array(n).fill(INF);
      const inq = new Uint8Array(n);
      const pe = new Int32Array(n).fill(-1);
      dist[s] = 0;
      const q = [s]; inq[s] = 1;
      while (q.length) {
        const u = q.shift(); inq[u] = 0; iters++;
        for (let e = this.head[u]; e !== -1; e = this.next[e]) {
          if (this.cap[e] <= 0) continue;
          const v = this.to[e], nd = dist[u] + this.cost[e];
          if (nd < dist[v] - 1e-9) {
            dist[v] = nd; pe[v] = e;
            if (!inq[v]) { inq[v] = 1; q.push(v); }
          }
        }
      }
      if (dist[t] === INF) break;
      let push = INF;
      for (let v = t; v !== s; ) { const e = pe[v]; push = Math.min(push, this.cap[e]); v = this.to[e ^ 1]; }
      for (let v = t; v !== s; ) { const e = pe[v]; this.cap[e] -= push; this.cap[e ^ 1] += push; v = this.to[e ^ 1]; }
      flow += push; cost += push * dist[t];
    }
    return { flow, cost, iters };
  }
}

if (typeof module !== 'undefined') module.exports = {
  MinHeap, dijkstra, dijkstraAll, astar, astarTraced, biDijkstra, pathFrom,
  hungarian, greedyAssign, fcfsAssign, hopcroftKarp, MCMF,
};

/* ============================================================
   ALT PREPROCESSING — A*, Landmarks, Triangle inequality
   For undirected graphs with symmetric costs, for any landmark L
       |d(L,u) - d(L,t)|  <=  d(u,t)
   so the max over landmarks is an admissible, consistent and
   much tighter heuristic than the great-circle bound.
   ============================================================ */
function selectLandmarks(net, k = 8) {
  const N = net.nodes.length;
  const picked = [];
  // farthest-point selection: start from an arbitrary node, then
  // repeatedly take the node furthest from everything chosen so far
  let cur = 0;
  const minD = new Float64Array(N).fill(INF);
  for (let r = 0; r < k; r++) {
    const { dist } = dijkstraAll(net, cur);
    picked.push(cur);
    let bestNode = -1, bestVal = -1;
    for (let u = 0; u < N; u++) {
      if (dist[u] < minD[u]) minD[u] = dist[u];
      if (minD[u] > bestVal && isFinite(minD[u])) { bestVal = minD[u]; bestNode = u; }
    }
    cur = bestNode >= 0 ? bestNode : (cur + 7) % N;
  }
  return picked;
}

function buildALT(net, k = 8) {
  const t0 = Date.now();
  const landmarks = selectLandmarks(net, k);
  const tables = landmarks.map(L => dijkstraAll(net, L).dist);
  return { landmarks, tables, prepMs: Date.now() - t0, bytes: landmarks.length * net.nodes.length * 8 };
}

function altH(alt, u, t) {
  let best = 0;
  for (const tab of alt.tables) {
    const d = Math.abs(tab[u] - tab[t]);
    if (d > best) best = d;
  }
  return best;
}

/* A* with a pluggable heuristic and an optional weight.
   weight w > 1 gives w-admissible search: cost <= w * optimal. */
function astarH(net, src, goal, hFn, w = 1, surge = 1, trace = false) {
  const N = net.nodes.length;
  const g = new Float64Array(N).fill(INF);
  const prevE = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const pq = new MinHeap(N);
  const order = trace ? [] : null;
  let expanded = 0;
  g[src] = 0; pq.push(src, w * hFn(src, goal));
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    if (trace) order.push(u);
    if (u === goal) break;
    const gu = g[u];
    for (const ek of net.nodes[u].adj) {
      const e = net.edges[ek];
      const v = e.a === u ? e.b : e.a;
      if (done[v]) continue;
      const ng = gu + net.cost(e, surge);
      if (ng < g[v]) { g[v] = ng; prevE[v] = ek; pq.push(v, ng + w * hFn(v, goal)); }
    }
  }
  return { cost: g[goal], prevE, expanded, order };
}

if (typeof module !== 'undefined') {
  module.exports.selectLandmarks = selectLandmarks;
  module.exports.buildALT = buildALT;
  module.exports.altH = altH;
  module.exports.astarH = astarH;
}
