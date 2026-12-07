/* ============================================================
   ALGORITHM CORE — directed graph
   Binary heap · Dijkstra (forward and reverse) · A* ·
   bidirectional Dijkstra · ALT with forward AND backward
   landmark tables · Hungarian · Hopcroft–Karp · min-cost flow

   One-way streets make the graph directed. That breaks the
   symmetric ALT bound used on an undirected graph: d(u,v) is
   no longer d(v,u), so a single distance table per landmark is
   not a valid bound. Two tables per landmark are needed.
   ============================================================ */
'use strict';

class MinHeap {
  constructor(n) {
    this.key = new Float64Array(n + 1);
    this.item = new Int32Array(n + 1);
    this.pos = new Int32Array(n).fill(-1);
    this.size = 0;
  }
  get length() { return this.size; }
  clear() { for (let i = 1; i <= this.size; i++) this.pos[this.item[i]] = -1; this.size = 0; }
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

/* ---------- one-to-all, forward: d(src, ·) ---------- */
function dijkstraAll(net, src, surge = 1) {
  const { n, fOff, fArc, aTo } = net;
  const dist = new Float64Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const pq = new MinHeap(n);
  let expanded = 0;
  dist[src] = 0; pq.push(src, 0);
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    const du = dist[u];
    for (let i = fOff[u]; i < fOff[u + 1]; i++) {
      const k = fArc[i], v = aTo[k];
      if (done[v]) continue;
      const nd = du + net.cost(k, surge);
      if (nd < dist[v]) { dist[v] = nd; prev[v] = k; pq.push(v, nd); }
    }
  }
  return { dist, prev, expanded };
}

/* ---------- one-to-all, reverse: d(·, dst) ----------
   Travel times INTO a node. This is what dispatch needs: how
   long every ambulance would take to reach one incident. On a
   directed graph it is a different computation from the above. */
function dijkstraAllTo(net, dst, surge = 1) {
  const { n, bOff, bArc, aFrom } = net;
  const dist = new Float64Array(n).fill(INF);
  const next = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const pq = new MinHeap(n);
  let expanded = 0;
  dist[dst] = 0; pq.push(dst, 0);
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    const du = dist[u];
    for (let i = bOff[u]; i < bOff[u + 1]; i++) {
      const k = bArc[i], v = aFrom[k];
      if (done[v]) continue;
      const nd = du + net.cost(k, surge);
      if (nd < dist[v]) { dist[v] = nd; next[v] = k; pq.push(v, nd); }
    }
  }
  return { dist, next, expanded };
}

/* ---------- point-to-point A* with a pluggable heuristic ----------
   hFn === null gives plain Dijkstra. w > 1 gives w-admissible search. */
function astarH(net, src, goal, hFn, w = 1, surge = 1, trace = false) {
  const { n, fOff, fArc, aTo } = net;
  const g = new Float64Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const pq = new MinHeap(n);
  const order = trace ? [] : null;
  let expanded = 0;
  const h = hFn || (() => 0);
  g[src] = 0; pq.push(src, w * h(src, goal));
  while (pq.length) {
    const u = pq.pop();
    if (done[u]) continue;
    done[u] = 1; expanded++;
    if (trace) order.push(u);
    if (u === goal) break;
    const gu = g[u];
    for (let i = fOff[u]; i < fOff[u + 1]; i++) {
      const k = fArc[i], v = aTo[k];
      if (done[v]) continue;
      const ng = gu + net.cost(k, surge);
      if (ng < g[v]) { g[v] = ng; prev[v] = k; pq.push(v, ng + w * h(v, goal)); }
    }
  }
  return { cost: g[goal], dist: g, prev, expanded, order };
}
const dijkstra = (net, s, t, surge = 1) => astarH(net, s, t, null, 1, surge);

/* ---------- bidirectional Dijkstra on a directed graph ----------
   Forward search follows out-arcs from the source; the reverse
   search follows in-arcs from the target. */
function biDijkstra(net, src, goal, surge = 1) {
  if (src === goal) return { cost: 0, expanded: 1 };
  const { n, fOff, fArc, aTo, bOff, bArc, aFrom } = net;
  const dF = new Float64Array(n).fill(INF), dB = new Float64Array(n).fill(INF);
  const sF = new Uint8Array(n), sB = new Uint8Array(n);
  const qF = new MinHeap(n), qB = new MinHeap(n);
  dF[src] = 0; qF.push(src, 0);
  dB[goal] = 0; qB.push(goal, 0);
  let mu = INF, expanded = 0, topF = 0, topB = 0;
  while (qF.length && qB.length) {
    if (topF + topB >= mu) break;
    const forward = qF.length <= qB.length;
    const q = forward ? qF : qB;
    const d = forward ? dF : dB, s = forward ? sF : sB;
    const od = forward ? dB : dF, os = forward ? sB : sF;
    const off = forward ? fOff : bOff, arcs = forward ? fArc : bArc;
    const other = forward ? aTo : aFrom;
    const u = q.pop();
    if (s[u]) continue;
    s[u] = 1; expanded++;
    if (forward) topF = d[u]; else topB = d[u];
    const du = d[u];
    if (os[u] && du + od[u] < mu) mu = du + od[u];
    for (let i = off[u]; i < off[u + 1]; i++) {
      const k = arcs[i], v = other[k];
      const nd = du + net.cost(k, surge);
      if (nd < d[v]) { d[v] = nd; q.push(v, nd); }
      if (os[v] && d[v] + od[v] < mu) mu = d[v] + od[v];
    }
  }
  return { cost: mu, expanded };
}

/* reconstruct a node path from a prev-arc array */
function pathFrom(net, prev, src, goal) {
  const out = [];
  let u = goal, guard = 0;
  while (u !== src && guard++ < 1e7) {
    const k = prev[u];
    if (k < 0) return null;
    out.push(u);
    u = net.aFrom[k];
  }
  out.push(src);
  return out.reverse();
}
/* the arcs of that path, in order — needed to draw real road shapes */
function arcsFrom(net, prev, src, goal) {
  const out = [];
  let u = goal, guard = 0;
  while (u !== src && guard++ < 1e7) {
    const k = prev[u];
    if (k < 0) return null;
    out.push(k);
    u = net.aFrom[k];
  }
  return out.reverse();
}

/* ============================================================
   ALT for a DIRECTED graph
   For landmark L we store both trees:
     dFrom[L][v] = d(L, v)     (forward Dijkstra from L)
     dTo[L][v]   = d(v, L)     (reverse Dijkstra into L)
   Both of these are lower bounds on d(u,t):
     d(u,t) >= d(u,L) - d(t,L) = dTo[L][u]   - dTo[L][t]
     d(u,t) >= d(L,t) - d(L,u) = dFrom[L][t] - dFrom[L][u]
   The maximum over landmarks and over both forms is admissible
   and consistent, so A* still returns exact shortest paths.
   ============================================================ */
function selectLandmarks(net, k = 12) {
  const picked = [];
  const minD = new Float64Array(net.n).fill(INF);
  let cur = 0;
  for (let r = 0; r < k; r++) {
    const { dist } = dijkstraAll(net, cur);
    picked.push(cur);
    let best = -1, bv = -1;
    for (let u = 0; u < net.n; u++) {
      if (dist[u] < minD[u]) minD[u] = dist[u];
      if (isFinite(minD[u]) && minD[u] > bv) { bv = minD[u]; best = u; }
    }
    cur = best >= 0 ? best : (cur + 7919) % net.n;
  }
  return picked;
}

function buildALT(net, k = 12) {
  const t0 = Date.now();
  const landmarks = selectLandmarks(net, k);
  const from = landmarks.map(L => dijkstraAll(net, L).dist);
  const to = landmarks.map(L => dijkstraAllTo(net, L).dist);
  return { landmarks, from, to, k: landmarks.length,
           prepMs: Date.now() - t0,
           bytes: landmarks.length * net.n * 8 * 2 };
}

function altH(alt, u, t) {
  let best = 0;
  const K = alt.k;
  for (let i = 0; i < K; i++) {
    const tt = alt.to[i], ff = alt.from[i];
    const a = tt[u] - tt[t];
    if (a > best) best = a;
    const b = ff[t] - ff[u];
    if (b > best) best = b;
  }
  return best;
}

/* ============================================================
   HUNGARIAN ALGORITHM (Kuhn–Munkres), O(n^3)
   ============================================================ */
function hungarian(costIn) {
  const nR = costIn.length;
  if (nR === 0) return { rowToCol: [], cost: 0 };
  const nC = costIn[0].length;
  const n = Math.max(nR, nC);
  const a = [];
  for (let i = 0; i < n; i++) {
    const row = new Float64Array(n);
    for (let j = 0; j < n; j++) row[j] = (i < nR && j < nC) ? costIn[i][j] : 0;
    a.push(row);
  }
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

function greedyAssign(cost) {
  const nR = cost.length; if (!nR) return { rowToCol: [], cost: 0 };
  const nC = cost[0].length;
  const rowToCol = new Array(nR).fill(-1);
  const usedC = new Uint8Array(nC), usedR = new Uint8Array(nR);
  let total = 0;
  const m = Math.min(nR, nC);
  for (let s = 0; s < m; s++) {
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

function fcfsAssign(cost) {
  const nR = cost.length; if (!nR) return { rowToCol: [], cost: 0 };
  const nC = cost[0].length;
  const rowToCol = new Array(nR).fill(-1);
  let total = 0;
  for (let j = 0; j < nC; j++) {
    let best = INF, bi = -1;
    for (let i = 0; i < nR; i++) {
      if (rowToCol[i] !== -1) continue;
      if (cost[i][j] < best) { best = cost[i][j]; bi = i; }
    }
    if (bi >= 0) { rowToCol[bi] = j; total += best; }
  }
  return { rowToCol, cost: total };
}

function hopcroftKarp(adj, nRight) {
  const nL = adj.length;
  const matchL = new Int32Array(nL).fill(-1);
  const matchR = new Int32Array(nRight).fill(-1);
  const dist = new Int32Array(nL);
  let matching = 0;
  for (;;) {
    const q = [];
    for (let u = 0; u < nL; u++) {
      if (matchL[u] === -1) { dist[u] = 0; q.push(u); } else dist[u] = -1;
    }
    let found = false;
    for (let qi = 0; qi < q.length; qi++) {
      const u = q[qi];
      for (const v of adj[u]) {
        const w = matchR[v];
        if (w === -1) found = true;
        else if (dist[w] === -1) { dist[w] = dist[u] + 1; q.push(w); }
      }
    }
    if (!found) break;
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
  return { matchL, matchR, matching };
}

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
  MinHeap, dijkstra, dijkstraAll, dijkstraAllTo, astarH, biDijkstra,
  pathFrom, arcsFrom, selectLandmarks, buildALT, altH,
  hungarian, greedyAssign, fcfsAssign, hopcroftKarp, MCMF,
};
