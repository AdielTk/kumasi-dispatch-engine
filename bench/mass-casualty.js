'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js'); const A = require('../src/algos.js');
const net = G.buildNetwork();
const rndTop = G.mulberry32(777);
const REPS = 200;

/* a mass-casualty incident: k casualties clustered near one epicentre */
function scenario(seed, k) {
  const rnd = G.mulberry32(seed);
  const epi = Math.floor(rnd() * net.nodes.length);
  const { dist } = A.dijkstraAll(net, epi);
  const near = [];
  for (let u = 0; u < net.nodes.length; u++) if (dist[u] < 240) near.push(u);   // ~4 min travel
  const pool = near.length >= 3 ? near : [epi];
  const script = [];
  for (let i = 0; i < k; i++) {
    const r = rnd();
    const priIdx = r < 0.40 ? 0 : r < 0.80 ? 1 : 2;
    script.push({ t: 60 + i * 0.01, node: pool[Math.floor(rnd() * pool.length)], priIdx,
                  blood: null, units: 1 });
  }
  return script;
}

function run(strategy, script, seed) {
  const s = new S.Sim(net, { seed, script, strategy, batchWindow: 30, fleet: 12, lambdaPerHour: 0 });
  s.stepTo(6 * 3600);
  const rts = s.responses.map(r => r.rt);
  const w = { P1: 3, P2: 1.5, P3: 1 };
  const obj = s.responses.reduce((a, r) => a + w[r.pri] * r.rt, 0);
  const p1 = s.responses.filter(r => r.pri === 'P1').map(r => r.rt);
  return {
    n: rts.length,
    mean: rts.reduce((a, b) => a + b, 0) / Math.max(1, rts.length),
    last: Math.max(...rts, 0),
    p1: p1.length ? p1.reduce((a, b) => a + b, 0) / p1.length : 0,
    obj,
  };
}
function stat(v) {
  const n = v.length, mu = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, n - 1));
  return { mu, se: sd / Math.sqrt(n) };
}

const out = {};
console.log('Mass-casualty response · 12 units all available · ' + REPS + ' paired replications per size\n');
console.log('casualties  strategy     mean resp   P1 mean   last reached   weighted objective   vs greedy');
for (const k of [4, 8, 12, 16]) {
  const scripts = [];
  for (let i = 0; i < REPS; i++) scripts.push(scenario(5000 + i * 31 + k, k));
  const res = {};
  for (const st of ['hungarian', 'greedy', 'fcfs']) res[st] = scripts.map((sc, i) => run(st, sc, 5000 + i));
  out[k] = {};
  for (const st of ['hungarian', 'greedy', 'fcfs']) {
    const m = stat(res[st].map(x => x.mean)), p1 = stat(res[st].map(x => x.p1)),
          l = stat(res[st].map(x => x.last)), o = stat(res[st].map(x => x.obj));
    out[k][st] = { mean: m, p1, last: l, obj: o };
    const d = res['greedy'].map((g, i) => (res[st][i].obj - g.obj) / g.obj);
    const ds = stat(d);
    console.log(String(k).padStart(8), ' ', st.padEnd(12),
      (m.mu / 60).toFixed(2).padStart(7),
      (p1.mu / 60).toFixed(2).padStart(10),
      (l.mu / 60).toFixed(2).padStart(13),
      (o.mu / 60).toFixed(1).padStart(18),
      (st === 'greedy' ? '—' : (ds.mu * 100).toFixed(2) + '% ±' + (ds.se * 100).toFixed(2)).padStart(16));
  }
  console.log('');
}
require('fs').writeFileSync(__dirname + '/../results_mci.json', JSON.stringify(out, null, 1));
console.log('written results_mci.json');
