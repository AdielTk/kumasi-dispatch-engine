/* ============================================================
   DISCRETE-EVENT DISPATCH SIMULATION — directed road network
   ============================================================ */
'use strict';
if (typeof require === 'function' && typeof window === 'undefined') {
  Object.assign(globalThis, require('./graph.js'), require('./algos.js'));
}

/* ---- blood group frequencies, Ghana ----
   ABO from a 2024 nationwide systematic review (O 54.72, B 21.74,
   A 19.65, AB 3.89); Rh(D) negative 7.72%, combined assuming
   independence. */
const ABO = [['O', 0.5472], ['B', 0.2174], ['A', 0.1965], ['AB', 0.0389]];
const RH_NEG = 0.0772;
const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const BLOOD_FREQ = (() => {
  const f = {};
  for (const [g, p] of ABO) { f[g + '-'] = p * RH_NEG; f[g + '+'] = p * (1 - RH_NEG); }
  return BLOOD_TYPES.map(t => f[t]);
})();
const ANTIGENS = { 'O-': [0,0,0], 'O+': [0,0,1], 'A-': [1,0,0], 'A+': [1,0,1],
                   'B-': [0,1,0], 'B+': [0,1,1], 'AB-': [1,1,0], 'AB+': [1,1,1] };
function compatible(donor, recip) {
  const d = ANTIGENS[donor], r = ANTIGENS[recip];
  return d[0] <= r[0] && d[1] <= r[1] && d[2] <= r[2];
}
const UNIVERSALITY = { 'O-': 10, 'O+': 4, 'A-': 6, 'B-': 6, 'AB-': 5, 'A+': 2, 'B+': 2, 'AB+': 0 };

const PRIORITY = [
  { k: 'P1', label: 'Immediate', w: 3.0, p: 0.22, scene: [9, 16], blood: 0.42 },
  { k: 'P2', label: 'Urgent',    w: 1.5, p: 0.41, scene: [6, 11], blood: 0.12 },
  { k: 'P3', label: 'Delayed',   w: 1.0, p: 0.37, scene: [4, 8],  blood: 0.02 },
];

class EventQueue {
  constructor() { this.a = []; }
  get length() { return this.a.length; }
  push(t, ev) {
    const a = this.a; a.push({ t, ev });
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].t <= a[i].t) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1].t < a[c].t) c++;
        if (a[c].t >= a[i].t) break;
        [a[c], a[i]] = [a[i], a[c]]; i = c;
      }
    }
    return top;
  }
}

/* ------------------------------------------------------------
   Shared precomputation. Built once and reused across every
   replication: landmark tables, hospital distance tables and
   the demand sampling distribution.
   ------------------------------------------------------------ */
function makeContext(net, landmarks = 12) {
  const alt = buildALT(net, landmarks);
  /* d(x -> hospital) for every node x, one reverse search per facility */
  const toHosp = net.hospitals.map(h => dijkstraAllTo(net, h).dist);
  /* incident intensity decays from the city centre */
  const w = new Float64Array(net.n);
  let tot = 0;
  for (let i = 0; i < net.n; i++) {
    const d = haversine(net.lat[i], net.lng[i], CENTRE.lat, CENTRE.lng);
    w[i] = Math.exp(-d / 3400) + 0.03;
    tot += w[i];
  }
  const cdf = new Float64Array(net.n);
  let acc = 0;
  for (let i = 0; i < net.n; i++) { acc += w[i] / tot; cdf[i] = acc; }
  return { net, alt, toHosp, cdf, weights: w,
           h: (u, t) => altH(alt, u, t) };
}

const DEFAULTS = {
  lambdaPerHour: 6, fleet: 8, strategy: 'hungarian', divert: true,
  batchWindow: 45, surge: 1, handoverMin: [12, 22], targetSec: 8 * 60, seed: 7,
};

class Sim {
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    this.net = ctx.net;
    this.o = Object.assign({}, DEFAULTS, opts);
    this.rnd = mulberry32(this.o.seed);
    this.t = 0;
    this.q = new EventQueue();
    this.incidents = []; this.pending = []; this.responses = []; this.log = [];
    this.nextId = 1;
    this.assignCalls = 0; this.shapes = {};

    const bases = [];
    const def = this.net.hospitals;
    const pool = (this.o.bases && this.o.bases.length) ? this.o.bases : def;
    for (let i = 0; i < this.o.fleet; i++) bases.push(pool[i % pool.length]);
    this.amb = bases.map((b, i) => ({
      id: i + 1, base: b, at: b, state: 'idle', gen: 0,
      route: null, legStart: 0, legEnd: 0, inc: null, trips: 0,
    }));

    this.stock = {};
    BLOOD_TYPES.forEach((t, i) => {
      this.stock[t] = Math.max(0, Math.round(BLOOD_FREQ[i] * 120 * (0.7 + 0.6 * this.rnd())));
    });
    this.bloodQueue = [];
    this.bloodLog = { requested: 0, issued: 0, unmet: 0, exact: 0, substituted: 0 };

    this.script = this.o.script || null;
    this.scriptI = 0;
    if (this.script) { if (this.script.length) this.q.push(this.script[0].t, { k: 'incident' }); }
    else this.q.push(this.expo(), { k: 'incident' });
    this.q.push(this.o.batchWindow, { k: 'dispatch' });
  }

  expo() { return this.t - Math.log(1 - this.rnd()) * 3600 / this.o.lambdaPerHour; }
  pickNode() {
    const r = this.rnd(), cdf = this.ctx.cdf;
    let lo = 0, hi = cdf.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    return lo;
  }
  pickBlood() {
    const r = this.rnd(); let a = 0;
    for (let i = 0; i < BLOOD_TYPES.length; i++) { a += BLOOD_FREQ[i]; if (r <= a) return BLOOD_TYPES[i]; }
    return 'O+';
  }
  pickPriority() {
    const r = this.rnd(); let a = 0;
    for (const p of PRIORITY) { a += p.p; if (r <= a) return p; }
    return PRIORITY[2];
  }

  /* ---------- routing ---------- */
  route(from, to) {
    const net = this.net;
    const r = astarH(net, from, to, this.ctx.h, 1, this.o.surge);
    const arcs = arcsFrom(net, r.prev, from, to) || [];
    const pts = [], cum = [0];
    let acc = 0;
    if (!arcs.length) {
      pts.push([net.lat[from], net.lng[from]], [net.lat[to], net.lng[to]]);
      cum.push(Math.max(1, r.cost || 1));
    } else {
      for (const k of arcs) {
        const p = arcPoints(net, k);
        const tArc = net.cost(k, this.o.surge);
        let len = 0;
        for (let i = 1; i < p.length; i++) len += haversine(p[i-1][0], p[i-1][1], p[i][0], p[i][1]);
        if (!pts.length) pts.push(p[0]);
        for (let i = 1; i < p.length; i++) {
          const seg = haversine(p[i-1][0], p[i-1][1], p[i][0], p[i][1]);
          acc += tArc * (len > 0 ? seg / len : 1 / (p.length - 1));
          pts.push(p[i]); cum.push(acc);
        }
      }
    }
    return { cost: isFinite(r.cost) ? r.cost : acc, pts, cum, arcs, expanded: r.expanded };
  }

  posOf(a) {
    const net = this.net;
    if (a.route && (a.state === 'enroute' || a.state === 'transport' || a.state === 'returning')) {
      const c = a.route.cum, tot = c[c.length - 1] || 1;
      const d = Math.max(0, Math.min(tot, this.t - a.legStart));
      let lo = 0, hi = c.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < d) lo = m + 1; else hi = m; }
      const i = Math.max(1, lo);
      const t0 = c[i - 1], t1 = c[i], f = t1 > t0 ? (d - t0) / (t1 - t0) : 0;
      const A = a.route.pts[i - 1], B = a.route.pts[i];
      return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
    }
    const nd = (a.state === 'onscene' && a.inc) ? a.inc.node : a.at;
    return [net.lat[nd], net.lng[nd]];
  }
  /* nearest graph node to a unit's current position, for ETA lookups */
  nodeOf(a) {
    if (a.state === 'idle') return a.at;
    if (!a.route) return a.at;
    const c = a.route.cum, tot = c[c.length - 1] || 1;
    const d = Math.max(0, Math.min(tot, this.t - a.legStart));
    let acc = 0;
    for (const k of a.route.arcs) {
      acc += this.net.cost(k, this.o.surge);
      if (acc >= d) return this.net.aTo[k];
    }
    return a.at;
  }
  freeIn(a) {
    if (a.state === 'idle' || a.state === 'returning') return 0;
    return Math.max(0, a.legEnd - this.t);
  }
  available() {
    return this.o.divert
      ? this.amb.filter(a => a.state === 'idle' || a.state === 'returning')
      : this.amb.filter(a => a.state === 'idle');
  }

  nearestHospital(node) {
    let bh = -1, bd = Infinity;
    const H = this.net.hospitals, T = this.ctx.toHosp;
    for (let i = 0; i < H.length; i++) {
      const d = T[i][node];
      if (d < bd) { bd = d; bh = H[i]; }
    }
    return { node: bh, eta: bd };
  }

  /* ---------- the dispatch decision ---------- */
  dispatch() {
    const avail = this.available();
    if (!avail.length || !this.pending.length) return;
    /* one reverse search per open call gives the travel time from
       every ambulance to that call — directed, so this is not the
       same as searching outward from the call */
    const tables = this.pending.map(inc => dijkstraAllTo(this.net, inc.node, this.o.surge).dist);
    const nodes = avail.map(a => this.nodeOf(a));
    const free = avail.map(a => this.freeIn(a));
    const cost = avail.map((a, i) => this.pending.map((inc, j) => {
      const eta = tables[j][nodes[i]];
      return (isFinite(eta) ? eta + free[i] : 1e7) * inc.pri.w;
    }));
    let sol;
    if (this.o.strategy === 'hungarian') sol = hungarian(cost);
    else if (this.o.strategy === 'greedy') sol = greedyAssign(cost);
    else sol = fcfsAssign(cost);
    this.assignCalls++;
    const shape = Math.min(avail.length, this.pending.length);
    this.shapes[shape] = (this.shapes[shape] || 0) + 1;
    if (shape >= 2) {
      const g = greedyAssign(cost);
      this.lastCompare = { optimal: sol.cost, greedy: g.cost, size: shape };
      this.optGap = this.optGap || { n: 0, sum: 0, wins: 0 };
      this.optGap.n++;
      if (g.cost > sol.cost + 1e-9) { this.optGap.wins++; this.optGap.sum += (g.cost - sol.cost) / g.cost; }
    }

    const taken = [];
    sol.rowToCol.forEach((j, i) => {
      if (j < 0 || j >= this.pending.length) return;
      const a = avail[i], inc = this.pending[j];
      if (inc.onSceneAt !== null) return;
      const r = this.route(nodes[i], inc.node);
      a.state = 'enroute'; a.inc = inc; a.route = r; a.at = inc.node; a.gen++;
      a.legStart = this.t; a.legEnd = this.t + r.cost + free[i];
      inc.assignedAt = this.t; inc.amb = a.id; inc.eta = a.legEnd - this.t;
      const hosp = this.nearestHospital(inc.node);
      inc.hospital = hosp.node; inc.hospitalEta = hosp.eta;
      this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
      taken.push(inc);
    });
    this.pending = this.pending.filter(p => !taken.includes(p));
  }

  injectCluster(k = 10, epi = null) {
    const net = this.net;
    if (epi == null) {
      const c = net.postCandidates[Math.floor(this.rnd() * net.postCandidates.length)];
      epi = c.node;
    }
    const { dist } = dijkstraAll(net, epi, this.o.surge);
    const pool = [];
    for (let u = 0; u < net.n; u++) if (dist[u] < 200) pool.push(u);
    const use = pool.length > 3 ? pool : [epi];
    for (let i = 0; i < k; i++) {
      const r = this.rnd();
      const pri = PRIORITY[r < 0.40 ? 0 : r < 0.80 ? 1 : 2];
      this.makeIncident(use[Math.floor(this.rnd() * use.length)], pri,
        this.rnd() < pri.blood ? this.pickBlood() : null, 1 + Math.floor(this.rnd() * 2), true);
    }
    this.log.push({ t: this.t, mci: true,
      m: `MASS CASUALTY · ${k} patients · ${this.placeNear(epi)}` });
    this.dispatch();
    return this.lastCompare;
  }

  placeNear(node) {
    const net = this.net;
    let best = '', bd = Infinity;
    for (const p of net.settlements) {
      const d = haversine(net.lat[node], net.lng[node], net.lat[p.node], net.lng[p.node]);
      if (d < bd) { bd = d; best = p.name; }
    }
    return best || ('node ' + node);
  }

  makeIncident(node, pri, blood, units, mci) {
    const id = this.nextId++;
    const sr = mulberry32(this.o.seed * 7919 + id * 104729);
    const inc = {
      id, node, pri, t0: this.t, assignedAt: null, onSceneAt: null, amb: null, blood, mci: !!mci,
      sceneSec: (pri.scene[0] + (pri.scene[1] - pri.scene[0]) * sr()) * 60,
      handoverSec: (this.o.handoverMin[0] + (this.o.handoverMin[1] - this.o.handoverMin[0]) * sr()) * 60,
    };
    this.incidents.push(inc); this.pending.push(inc);
    if (blood) {
      this.bloodQueue.push({ incId: id, type: blood, units, pri: pri.k, filled: 0 });
      this.bloodLog.requested += units;
    }
    return inc;
  }

  allocateBlood() {
    const reqs = this.bloodQueue.filter(r => !r.done);
    if (!reqs.length) return null;
    const types = BLOOD_TYPES.filter(t => this.stock[t] > 0);
    if (!types.length) return null;
    const S = 0, T = 1 + types.length + reqs.length;
    const f = new MCMF(T + 1);
    types.forEach((t, i) => f.addEdge(S, 1 + i, this.stock[t], 0));
    reqs.forEach((r, j) => f.addEdge(1 + types.length + j, T, r.units, 0));
    const em = [];
    types.forEach((t, i) => reqs.forEach((r, j) => {
      if (!compatible(t, r.type)) return;
      const c = UNIVERSALITY[t] + (t === r.type ? -3 : 0) +
                (r.pri === 'P1' ? -14 : r.pri === 'P2' ? -7 : 0) + 20;
      em.push({ e: f.addEdge(1 + i, 1 + types.length + j, r.units, c), t, r });
    }));
    const res = f.run(S, T);
    const issues = [];
    for (const { e, t, r } of em) {
      const used = r.units - f.cap[e];
      if (used > 0) {
        this.stock[t] -= used; r.filled = (r.filled || 0) + used;
        this.bloodLog.issued += used;
        if (t === r.type) this.bloodLog.exact += used; else this.bloodLog.substituted += used;
        issues.push({ from: t, to: r.type, units: used, pri: r.pri });
      }
      if ((r.filled || 0) >= r.units) r.done = true;
    }
    for (const r of reqs) if (!r.done) { this.bloodLog.unmet += r.units - (r.filled || 0); r.done = true; }
    return { issues, flow: res.flow, cost: res.cost };
  }

  stepTo(tEnd) {
    while (this.q.length && this.q.a[0].t <= tEnd) {
      const { t, ev } = this.q.pop();
      this.t = t;
      this.handle(ev);
    }
    this.t = tEnd;
  }

  handle(ev) {
    if (ev.k === 'incident') {
      let pri, node, blood, units;
      if (this.script) {
        const sp = this.script[this.scriptI];
        if (!sp) return;
        pri = PRIORITY[sp.priIdx]; node = sp.node; blood = sp.blood; units = sp.units;
      } else {
        pri = this.pickPriority(); node = this.pickNode();
        blood = this.rnd() < pri.blood ? this.pickBlood() : null;
        units = 1 + Math.floor(this.rnd() * 3);
      }
      const inc = this.makeIncident(node, pri, blood, units, false);
      this.log.push({ t: this.t, m: `call ${inc.id} · ${pri.k} · ${this.placeNear(node)}` });
      /* With a batching window the dispatcher waits a few seconds before
         assigning, which is what lets several open calls be solved
         together. Dispatch immediately only when batching is switched off. */
      if (this.o.batchWindow <= 0) this.dispatch();
      if (this.script) {
        this.scriptI++;
        const nx = this.script[this.scriptI];
        if (nx) this.q.push(nx.t, { k: 'incident' });
      } else this.q.push(this.expo(), { k: 'incident' });
      return;
    }
    if (ev.k === 'dispatch') {
      if (this.pending.length) this.dispatch();
      this.q.push(this.t + Math.max(5, this.o.batchWindow), { k: 'dispatch' });
      return;
    }
    if (ev.k === 'arrive') {
      const a = this.amb.find(x => x.id === ev.a);
      if (!a || ev.g !== a.gen) return;
      if (a.state === 'enroute') {
        const inc = a.inc;
        if (!inc || inc.onSceneAt !== null) { a.state = 'idle'; a.route = null; return; }
        inc.onSceneAt = this.t;
        const rt = this.t - inc.t0;
        this.responses.push({ id: inc.id, pri: inc.pri.k, rt });
        this.log.push({ t: this.t, m: `unit ${a.id} on scene, call ${inc.id} · ${(rt / 60).toFixed(1)} min` });
        a.state = 'onscene'; a.gen++;
        a.legStart = this.t; a.legEnd = this.t + inc.sceneSec;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        if (inc.blood) this.allocateBlood();
        return;
      }
      if (a.state === 'onscene') {
        const inc = a.inc;
        const r = this.route(inc.node, inc.hospital);
        a.state = 'transport'; a.route = r; a.at = inc.hospital; a.gen++;
        a.legStart = this.t; a.legEnd = this.t + r.cost;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        return;
      }
      if (a.state === 'transport') {
        a.state = 'handover'; a.trips++; a.gen++;
        a.legStart = this.t; a.legEnd = this.t + ((a.inc && a.inc.handoverSec) || 960); a.route = null;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        return;
      }
      if (a.state === 'handover') {
        if (a.at === a.base) { a.state = 'idle'; a.inc = null; a.route = null; this.dispatch(); return; }
        const r = this.route(a.at, a.base);
        a.state = 'returning'; a.route = r; a.at = a.base; a.inc = null; a.gen++;
        a.legStart = this.t; a.legEnd = this.t + r.cost;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        this.dispatch();
        return;
      }
      if (a.state === 'returning') { a.state = 'idle'; a.route = null; this.dispatch(); return; }
    }
  }

  stats() {
    const rts = this.responses.map(r => r.rt).sort((x, y) => x - y);
    const q = p => rts.length ? rts[Math.min(rts.length - 1, Math.floor(p * rts.length))] : 0;
    const byPri = {};
    for (const p of PRIORITY) {
      const v = this.responses.filter(r => r.pri === p.k).map(r => r.rt).sort((x, y) => x - y);
      byPri[p.k] = { n: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0,
                     p90: v.length ? v[Math.min(v.length - 1, Math.floor(0.9 * v.length))] : 0 };
    }
    return {
      calls: this.incidents.length, served: this.responses.length, waiting: this.pending.length,
      mean: rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : 0,
      p50: q(0.5), p90: q(0.9), p99: q(0.99),
      onTarget: rts.length ? rts.filter(r => r <= this.o.targetSec).length / rts.length : 0,
      byPri, trips: this.amb.reduce((a, x) => a + x.trips, 0),
      blood: this.bloodLog, stock: Object.assign({}, this.stock),
    };
  }
}

/* policy-independent incident stream, for paired replications */
function makeStream(ctx, { seed = 7, lambdaPerHour = 6, hours = 24 } = {}) {
  const rnd = mulberry32(seed);
  const cdf = ctx.cdf;
  const pickNode = () => {
    const r = rnd(); let lo = 0, hi = cdf.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    return lo;
  };
  const pickBlood = () => {
    const r = rnd(); let a = 0;
    for (let i = 0; i < BLOOD_TYPES.length; i++) { a += BLOOD_FREQ[i]; if (r <= a) return BLOOD_TYPES[i]; }
    return 'O+';
  };
  const out = []; let t = 0;
  const T = hours * 3600;
  for (;;) {
    t += -Math.log(1 - rnd()) * 3600 / lambdaPerHour;
    if (t > T) break;
    const r = rnd(); let acc = 0, pi = 2;
    for (let i = 0; i < PRIORITY.length; i++) { acc += PRIORITY[i].p; if (r <= acc) { pi = i; break; } }
    const needs = rnd() < PRIORITY[pi].blood;
    out.push({ t, node: pickNode(), priIdx: pi, blood: needs ? pickBlood() : null,
               units: 1 + Math.floor(rnd() * 3) });
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = {
  Sim, makeContext, makeStream, DEFAULTS, PRIORITY,
  BLOOD_TYPES, BLOOD_FREQ, compatible, UNIVERSALITY, ANTIGENS,
};
