/* ============================================================
   DISCRETE-EVENT DISPATCH SIMULATION
   Incidents arrive as a Poisson process; triage sets priority;
   a dispatcher solves an assignment problem over a batching
   window; ambulances travel, treat, transport and turn around.
   ============================================================ */
'use strict';
if (typeof require === 'function' && typeof window === 'undefined') {
  Object.assign(globalThis, require('./graph.js'), require('./algos.js'));
}

/* ---- blood group frequencies, Ghana ------------------------
   ABO from a 2024 nationwide systematic review (O 54.72,
   B 21.74, A 19.65, AB 3.89); Rh(D)-negative 7.72%.
   ABO and Rh are combined assuming independence.
   ----------------------------------------------------------- */
const ABO = [['O', 0.5472], ['B', 0.2174], ['A', 0.1965], ['AB', 0.0389]];
const RH_NEG = 0.0772;
const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const BLOOD_FREQ = (() => {
  const f = {};
  for (const [g, p] of ABO) { f[g + '-'] = p * RH_NEG; f[g + '+'] = p * (1 - RH_NEG); }
  return BLOOD_TYPES.map(t => f[t]);
})();
/* antigen bits: A, B, Rh */
const ANTIGENS = { 'O-': [0,0,0], 'O+': [0,0,1], 'A-': [1,0,0], 'A+': [1,0,1],
                   'B-': [0,1,0], 'B+': [0,1,1], 'AB-': [1,1,0], 'AB+': [1,1,1] };
/* red cells: donor's antigens must be a subset of the recipient's */
function compatible(donor, recip) {
  const d = ANTIGENS[donor], r = ANTIGENS[recip];
  return d[0] <= r[0] && d[1] <= r[1] && d[2] <= r[2];
}
/* how costly it is to spend a unit of this type (universal donors are precious) */
const UNIVERSALITY = { 'O-': 10, 'O+': 4, 'A-': 6, 'B-': 6, 'AB-': 5, 'A+': 2, 'B+': 2, 'AB+': 0 };

const PRIORITY = [
  { k: 'P1', label: 'Immediate',  w: 3.0, p: 0.22, scene: [9, 16], blood: 0.42 },
  { k: 'P2', label: 'Urgent',     w: 1.5, p: 0.41, scene: [6, 11], blood: 0.12 },
  { k: 'P3', label: 'Delayed',    w: 1.0, p: 0.37, scene: [4, 8],  blood: 0.02 },
];

/* generic time-ordered event heap */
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

const DEFAULTS = {
  lambdaPerHour: 6,       // incident arrival rate
  fleet: 8,               // ambulances
  strategy: 'hungarian',  // 'hungarian' | 'greedy' | 'fcfs'
  divert: true,           // may a unit returning to base be re-tasked?
  batchWindow: 45,        // seconds the dispatcher waits to batch calls
  surge: 1,               // traffic multiplier (1 = normal, 1.6 = rush hour)
  handoverMin: [12, 22],  // hospital turnaround
  targetSec: 8 * 60,      // response-time target
  seed: 7,
};

class Sim {
  constructor(net, opts = {}) {
    this.net = net;
    this.o = Object.assign({}, DEFAULTS, opts);
    this.rnd = mulberry32(this.o.seed);
    this.t = 0;
    this.q = new EventQueue();
    this.incidents = [];
    this.pending = [];
    this.responses = [];
    this.nextId = 1;
    this.busySec = 0;
    this.assignCalls = 0; this.assignCostSum = 0;
    this.log = [];
    this.alt = buildALT(net, 8);

    /* incident intensity: decays from the city centre */
    const w = [];
    for (const n of net.nodes) {
      const d = haversine(n.lat, n.lng, 6.6930, -1.6230);
      w.push(Math.exp(-d / 3400) + 0.06);
    }
    const tot = w.reduce((a, b) => a + b, 0);
    this.cum = []; let acc = 0;
    for (const x of w) { acc += x / tot; this.cum.push(acc); }

    /* fleet: stationed at receiving facilities, KATH weighted heaviest */
    const bases = [];
    const byId = id => net.index.get(id);
    if (this.o.bases && this.o.bases.length) {
      for (let i = 0; i < this.o.fleet; i++) bases.push(this.o.bases[i % this.o.bases.length]);
    } else {
      const plan = ['kath', 'kath', 'kath', 'manhyia_h', 'suntreso', 'knust_h', 'south_h', 'tafo_h', 'asokwa_h', 'kath', 'suntreso', 'knust_h'];
      for (let i = 0; i < this.o.fleet; i++) bases.push(byId(plan[i % plan.length]));
    }
    this.amb = bases.map((b, i) => ({
      id: i + 1, base: b, at: b, state: 'idle', target: -1, gen: 0,
      path: null, legStart: 0, legEnd: 0, inc: null, trips: 0, busy: 0,
    }));

    /* blood inventory (units on shelf per type) */
    this.stock = {};
    BLOOD_TYPES.forEach((t, i) => { this.stock[t] = Math.max(0, Math.round(BLOOD_FREQ[i] * 120 * (0.7 + 0.6 * this.rnd()))); });
    this.bloodQueue = [];
    this.bloodLog = { requested: 0, issued: 0, unmet: 0, exact: 0, substituted: 0 };

    /* a pre-generated incident stream lets every strategy face an
       identical sequence of calls (common random numbers) */
    this.script = this.o.script || null;
    this.scriptI = 0;
    if (this.script) {
      if (this.script.length) this.q.push(this.script[0].t, { k: 'incident' });
    } else {
      this.q.push(this.expo(), { k: 'incident' });
    }
    this.q.push(this.o.batchWindow, { k: 'dispatch' });
  }

  expo() { return this.t - Math.log(1 - this.rnd()) * 3600 / this.o.lambdaPerHour; }
  uni(a, b) { return a + (b - a) * this.rnd(); }
  pickNode() {
    const r = this.rnd(); let lo = 0, hi = this.cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.cum[m] < r) lo = m + 1; else hi = m; }
    return lo;
  }
  pickBlood() {
    const r = this.rnd(); let acc = 0;
    for (let i = 0; i < BLOOD_TYPES.length; i++) { acc += BLOOD_FREQ[i]; if (r <= acc) return BLOOD_TYPES[i]; }
    return 'O+';
  }
  pickPriority() {
    const r = this.rnd(); let acc = 0;
    for (const p of PRIORITY) { acc += p.p; if (r <= acc) return p; }
    return PRIORITY[2];
  }

  /* current node of an ambulance (its next waypoint if moving) */
  posNode(a) {
    if (a.state === 'idle') return a.at;
    if (!a.path) return a.at;
    const f = (this.t - a.legStart) / Math.max(1e-6, a.legEnd - a.legStart);
    const i = Math.min(a.path.nodes.length - 1, Math.floor(f * (a.path.nodes.length - 1)) + 1);
    return a.path.nodes[Math.max(0, i)];
  }
  /* time until an ambulance can start a new job, 0 if free now */
  freeIn(a) {
    if (a.state === 'idle') return 0;
    if (a.state === 'returning') return 0;          // divertible mid-return
    return Math.max(0, a.legEnd - this.t);
  }
  available() {
    return this.o.divert
      ? this.amb.filter(a => a.state === 'idle' || a.state === 'returning')
      : this.amb.filter(a => a.state === 'idle');
  }
  utilisation() {
    const busy = this.amb.filter(a => !(a.state === 'idle')).length;
    return busy / this.amb.length;
  }

  route(from, to) {
    const r = astarH(this.net, from, to, (u, t) => altH(this.alt, u, t), 1, this.o.surge);
    const nodes = pathFrom(this.net, r.prevE, from, to) || [from, to];
    /* cumulative travel time at each waypoint, for smooth interpolation */
    const cum = [0];
    for (let i = 1; i < nodes.length; i++) {
      let w = 0;
      for (const ek of this.net.nodes[nodes[i - 1]].adj) {
        const e = this.net.edges[ek];
        if (e.a === nodes[i] || e.b === nodes[i]) { w = this.net.cost(e, this.o.surge); break; }
      }
      cum.push(cum[i - 1] + w);
    }
    return { cost: r.cost, nodes, cum, expanded: r.expanded };
  }

  /* ---------- the dispatch decision ---------- */
  dispatch() {
    const avail = this.available();
    if (!avail.length || !this.pending.length) return;
    /* one Dijkstra per pending incident gives ETAs to every ambulance at once */
    const tables = this.pending.map(inc => dijkstraAll(this.net, inc.node, this.o.surge));
    const cost = avail.map(a => {
      const p = this.posNode(a);
      return this.pending.map((inc, j) => {
        const eta = tables[j].dist[p] + this.freeIn(a);
        return eta * inc.pri.w;
      });
    });
    let sol;
    if (this.o.strategy === 'hungarian') sol = hungarian(cost);
    else if (this.o.strategy === 'greedy') sol = greedyAssign(cost);
    else sol = fcfsAssign(cost);
    this.assignCalls++; this.assignCostSum += sol.cost;
    const shape = Math.min(avail.length, this.pending.length);
    this.shapes = this.shapes || {};
    this.shapes[shape] = (this.shapes[shape] || 0) + 1;
    if (shape >= 2) {
      /* how much does optimal beat greedy on THIS instance? */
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
      const from = this.posNode(a);
      const r = this.route(from, inc.node);
      a.state = 'enroute'; a.inc = inc; a.path = r;
      a.legStart = this.t; a.legEnd = this.t + r.cost + this.freeIn(a);
      a.at = inc.node; a.gen++;
      inc.assignedAt = this.t; inc.amb = a.id; inc.eta = a.legEnd - this.t;
      /* nearest receiving facility, free from the table we already built */
      let bh = -1, bd = Infinity;
      for (const h of this.net.hospitals) if (tables[j].dist[h] < bd) { bd = tables[j].dist[h]; bh = h; }
      inc.hospital = bh; inc.hospitalEta = bd;
      this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
      taken.push(inc);
    });
    this.pending = this.pending.filter(p => !taken.includes(p));
  }

  /* inject a cluster of simultaneous casualties near one point */
  injectCluster(k = 10, epi = null) {
    const net = this.net;
    if (epi == null) epi = net.hubs[Math.floor(this.rnd() * net.hubs.length)];
    const { dist } = dijkstraAll(net, epi, this.o.surge);
    const pool = [];
    for (let u = 0; u < net.nodes.length; u++) if (dist[u] < 240) pool.push(u);
    const use = pool.length > 3 ? pool : [epi];
    for (let i = 0; i < k; i++) {
      const r = this.rnd();
      const pri = PRIORITY[r < 0.40 ? 0 : r < 0.80 ? 1 : 2];
      const id = this.nextId++;
      const sr = mulberry32(this.o.seed * 7919 + id * 104729);
      const inc = {
        id, node: use[Math.floor(this.rnd() * use.length)], pri, t0: this.t,
        assignedAt: null, onSceneAt: null, amb: null, mci: true,
        blood: this.rnd() < pri.blood ? this.pickBlood() : null,
        sceneSec: (pri.scene[0] + (pri.scene[1] - pri.scene[0]) * sr()) * 60,
        handoverSec: (this.o.handoverMin[0] + (this.o.handoverMin[1] - this.o.handoverMin[0]) * sr()) * 60,
      };
      this.incidents.push(inc); this.pending.push(inc);
      if (inc.blood) {
        const units = 1 + Math.floor(this.rnd() * 2);
        this.bloodQueue.push({ incId: inc.id, type: inc.blood, units, pri: pri.k, filled: 0 });
        this.bloodLog.requested += units;
      }
    }
    this.log.push({ t: this.t, mci: true, m: `MASS CASUALTY · ${k} patients · ${net.nodes[epi].name || 'near road ' + epi}` });
    this.dispatch();
    return this.lastCompare;
  }

  /* ---------- blood allocation: min-cost max-flow ---------- */
  allocateBlood() {
    const reqs = this.bloodQueue.filter(r => !r.done);
    if (!reqs.length) return null;
    const types = BLOOD_TYPES.filter(t => this.stock[t] > 0);
    if (!types.length) return null;
    const S = 0, T = 1 + types.length + reqs.length;
    const f = new MCMF(T + 1);
    types.forEach((t, i) => f.addEdge(S, 1 + i, this.stock[t], 0));
    reqs.forEach((r, j) => f.addEdge(1 + types.length + j, T, r.units, 0));
    const edgeMap = [];
    types.forEach((t, i) => reqs.forEach((r, j) => {
      if (!compatible(t, r.type)) return;
      const exact = t === r.type ? -3 : 0;
      const urgency = r.pri === 'P1' ? -14 : r.pri === 'P2' ? -7 : 0;
      const e = f.addEdge(1 + i, 1 + types.length + j, r.units, UNIVERSALITY[t] + exact + urgency + 20);
      edgeMap.push({ e, t, r });
    }));
    const res = f.run(S, T);
    const issues = [];
    for (const { e, t, r } of edgeMap) {
      const used = r.units - f.cap[e] <= 0 ? 0 : (r.units - f.cap[e]);
      const sent = used;
      if (sent > 0) {
        this.stock[t] -= sent; r.filled = (r.filled || 0) + sent;
        this.bloodLog.issued += sent;
        if (t === r.type) this.bloodLog.exact += sent; else this.bloodLog.substituted += sent;
        issues.push({ from: t, to: r.type, units: sent, pri: r.pri });
      }
      if ((r.filled || 0) >= r.units) r.done = true;
    }
    for (const r of reqs) if (!r.done) { this.bloodLog.unmet += r.units - (r.filled || 0); r.done = true; }
    return { issues, flow: res.flow, cost: res.cost };
  }

  /* ---------- main loop ---------- */
  stepTo(tEnd) {
    while (this.q.length && this.q.a[0].t <= tEnd) {
      const { t, ev } = this.q.pop();
      this.t = t;
      this.handle(ev);
    }
    this.t = tEnd;
  }

  handle(ev) {
    const net = this.net;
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
      const id = this.nextId++;
      /* service times keyed to the incident id, so they are identical
         across strategies even though events interleave differently */
      const sr = mulberry32(this.o.seed * 7919 + id * 104729);
      const inc = {
        id, node, pri, t0: this.t, assignedAt: null, onSceneAt: null, amb: null, blood,
        sceneSec: (pri.scene[0] + (pri.scene[1] - pri.scene[0]) * sr()) * 60,
        handoverSec: (this.o.handoverMin[0] + (this.o.handoverMin[1] - this.o.handoverMin[0]) * sr()) * 60,
      };
      this.incidents.push(inc); this.pending.push(inc);
      if (inc.blood) {
        this.bloodQueue.push({ incId: inc.id, type: inc.blood, units, pri: pri.k, filled: 0 });
        this.bloodLog.requested += units;
      }
      this.log.push({ t: this.t, m: `call ${inc.id} · ${pri.k} · ${net.nodes[node].name || 'road ' + node}` });
      if (this.o.batchWindow <= 0) this.dispatch();
      if (this.script) {
        this.scriptI++;
        const nx = this.script[this.scriptI];
        if (nx) this.q.push(nx.t, { k: 'incident' });
      } else {
        this.q.push(this.expo(), { k: 'incident' });
      }
      return;
    }
    if (ev.k === 'dispatch') {
      this.dispatch();
      this.q.push(this.t + Math.max(5, this.o.batchWindow), { k: 'dispatch' });
      return;
    }
    if (ev.k === 'arrive') {
      const a = this.amb.find(x => x.id === ev.a);
      if (!a) return;
      if (ev.g !== a.gen) return;        // superseded: this unit was re-tasked
      if (a.state === 'enroute') {
        const inc = a.inc;
        if (!inc || inc.onSceneAt !== null) { a.state = 'idle'; a.path = null; return; }
        inc.onSceneAt = this.t;
        const rt = this.t - inc.t0;
        this.responses.push({ id: inc.id, pri: inc.pri.k, rt });
        this.log.push({ t: this.t, m: `unit ${a.id} on scene, call ${inc.id} · ${(rt / 60).toFixed(1)} min` });
        a.state = 'onscene';
        a.legStart = this.t; a.legEnd = this.t + inc.sceneSec; a.gen++;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        if (inc.blood) this.allocateBlood();
        return;
      }
      if (a.state === 'onscene') {
        const inc = a.inc;
        const r = this.route(inc.node, inc.hospital);
        a.state = 'transport'; a.path = r; a.at = inc.hospital;
        a.legStart = this.t; a.legEnd = this.t + r.cost; a.gen++;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        return;
      }
      if (a.state === 'transport') {
        a.state = 'handover'; a.trips++;
        const h = (a.inc && a.inc.handoverSec) || 16 * 60;
        a.legStart = this.t; a.legEnd = this.t + h; a.path = null; a.gen++;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        return;
      }
      if (a.state === 'handover') {
        if (a.at === a.base) { a.state = 'idle'; a.inc = null; a.path = null; return; }
        const r = this.route(a.at, a.base);
        a.state = 'returning'; a.path = r; a.at = a.base; a.inc = null;
        a.legStart = this.t; a.legEnd = this.t + r.cost; a.gen++;
        this.q.push(a.legEnd, { k: 'arrive', a: a.id, g: a.gen });
        return;
      }
      if (a.state === 'returning') { a.state = 'idle'; a.path = null; return; }
    }
  }

  stats() {
    const util = this.amb.reduce((a, x) => a + x.trips, 0);
    const rts = this.responses.map(r => r.rt).sort((x, y) => x - y);
    const q = p => rts.length ? rts[Math.min(rts.length - 1, Math.floor(p * rts.length))] : 0;
    const byPri = {};
    for (const p of PRIORITY) {
      const v = this.responses.filter(r => r.pri === p.k).map(r => r.rt).sort((x, y) => x - y);
      byPri[p.k] = { n: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0,
                     p90: v.length ? v[Math.min(v.length - 1, Math.floor(0.9 * v.length))] : 0 };
    }
    return {
      calls: this.incidents.length,
      served: this.responses.length,
      waiting: this.pending.length,
      mean: rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : 0,
      p50: q(0.5), p90: q(0.9), p99: q(0.99),
      onTarget: rts.length ? rts.filter(r => r <= this.o.targetSec).length / rts.length : 0,
      byPri,
      trips: util,
      blood: this.bloodLog,
      stock: Object.assign({}, this.stock),
    };
  }
}

/* build an incident stream independent of any dispatch policy */
function makeStream(net, { seed = 7, lambdaPerHour = 14, hours = 24 } = {}) {
  const rnd = mulberry32(seed);
  const w = [];
  for (const n of net.nodes) w.push(Math.exp(-haversine(n.lat, n.lng, 6.6930, -1.6230) / 3400) + 0.06);
  const tot = w.reduce((a, b) => a + b, 0);
  const cum = []; let acc = 0;
  for (const x of w) { acc += x / tot; cum.push(acc); }
  const pickNode = () => {
    const r = rnd(); let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    return lo;
  };
  const pickBlood = () => {
    const r = rnd(); let a = 0;
    for (let i = 0; i < BLOOD_TYPES.length; i++) { a += BLOOD_FREQ[i]; if (r <= a) return BLOOD_TYPES[i]; }
    return 'O+';
  };
  const out = [];
  let t = 0;
  const T = hours * 3600;
  for (;;) {
    t += -Math.log(1 - rnd()) * 3600 / lambdaPerHour;
    if (t > T) break;
    const r = rnd(); let acc2 = 0, pi = 2;
    for (let i = 0; i < PRIORITY.length; i++) { acc2 += PRIORITY[i].p; if (r <= acc2) { pi = i; break; } }
    const node = pickNode();
    const needs = rnd() < PRIORITY[pi].blood;
    out.push({ t, node, priIdx: pi, blood: needs ? pickBlood() : null, units: 1 + Math.floor(rnd() * 3) });
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { Sim, makeStream, DEFAULTS, PRIORITY, BLOOD_TYPES, BLOOD_FREQ, compatible, UNIVERSALITY, ANTIGENS };
