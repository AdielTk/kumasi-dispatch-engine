'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js');
const net = G.buildNetwork();
const HOURS = 48, SEEDS = 16, LAM = 6;

function run(opts, stream) {
  const s = new S.Sim(net, Object.assign({ script: stream, lambdaPerHour: LAM }, opts));
  s.stepTo(HOURS * 3600 + 6 * 3600);
  const r = s.stats();
  return { mean: r.mean, p90: r.p90, onTarget: r.onTarget, p1: r.byPri.P1.mean,
           served: r.served, calls: r.calls, trips: r.trips };
}
const streams = [];
for (let i = 0; i < SEEDS; i++) streams.push({ seed: 200 + i, s: S.makeStream(net, { seed: 200 + i, lambdaPerHour: LAM, hours: HOURS }) });

function stat(v) {
  const n = v.length, mu = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / (n - 1));
  return { mu, se: sd / Math.sqrt(n), n };
}
const out = { meta: { hours: HOURS, seeds: SEEDS, lambda: LAM, nodes: net.nodes.length, edges: net.edges.length } };

/* ---------- ablation ---------- */
const variants = [
  ['A  nearest idle unit only',      { strategy: 'greedy',    divert: false }],
  ['B  + divert returning units',    { strategy: 'greedy',    divert: true  }],
  ['C  + optimal assignment',        { strategy: 'hungarian', divert: true  }],
  ['D  arrival order (FCFS)',        { strategy: 'fcfs',      divert: true  }],
];
const R = {};
for (const [name, o] of variants) R[name] = streams.map(x => run(Object.assign({ seed: x.seed }, o), x.s));

console.log('Kumasi EMS simulation — ' + SEEDS + ' paired replications of ' + HOURS + ' h, lambda=' + LAM + '/h, 8 units');
console.log('(every variant faces an identical incident stream: common random numbers)\n');
console.log('variant                        mean resp      p90     P1 mean   within 8 min   served');
for (const [name] of variants) {
  const r = R[name], m = stat(r.map(x => x.mean)), p = stat(r.map(x => x.p90)),
        p1 = stat(r.map(x => x.p1)), t = stat(r.map(x => x.onTarget)), sv = stat(r.map(x => x.served / x.calls));
  console.log(name.padEnd(30),
    (m.mu / 60).toFixed(2).padStart(6) + ' ±' + (m.se / 60).toFixed(2),
    (p.mu / 60).toFixed(1).padStart(8),
    (p1.mu / 60).toFixed(2).padStart(10),
    (t.mu * 100).toFixed(1).padStart(13) + '%',
    (sv.mu * 100).toFixed(0).padStart(7) + '%');
}
/* paired differences, the statistic that common random numbers buys us */
function paired(a, b, key) {
  const d = R[a].map((x, i) => R[b][i][key] - x[key]);
  const s = stat(d);
  return { delta: s.mu, se: s.se, pct: 100 * s.mu / stat(R[a].map(x => x[key])).mu, t: s.mu / s.se };
}
console.log('\npaired improvements in mean response time (negative = faster):');
for (const [from, to] of [[variants[0][0], variants[1][0]], [variants[1][0], variants[2][0]], [variants[0][0], variants[2][0]]]) {
  const d = paired(from, to, 'mean');
  console.log('  ' + from.trim().slice(0, 24).padEnd(26) + ' -> ' + to.trim().slice(0, 24).padEnd(26) +
    (d.delta / 60).toFixed(2).padStart(7) + ' min  (' + d.pct.toFixed(1) + '%)   t = ' + d.t.toFixed(2));
}
out.ablation = {};
for (const [name] of variants) {
  const r = R[name];
  out.ablation[name] = { mean: stat(r.map(x => x.mean)), p90: stat(r.map(x => x.p90)),
                         onTarget: stat(r.map(x => x.onTarget)), p1: stat(r.map(x => x.p1)) };
}

/* ---------- load curve: the saturation cliff ---------- */
console.log('\n=== load curve (8 units, optimal assignment + diversion) ===\n');
console.log('lambda/h   offered load    mean resp     p90    within 8 min');
out.load = {};
for (const lam of [2, 4, 6, 7, 8, 9, 10]) {
  const st = [];
  for (let i = 0; i < 8; i++) {
    const stream = S.makeStream(net, { seed: 300 + i, lambdaPerHour: lam, hours: HOURS });
    const s = new S.Sim(net, { seed: 300 + i, script: stream, lambdaPerHour: lam, strategy: 'hungarian' });
    s.stepTo(HOURS * 3600 + 8 * 3600);
    const r = s.stats();
    st.push({ mean: r.mean, p90: r.p90, onTarget: r.onTarget, trips: r.trips });
  }
  const m = stat(st.map(x => x.mean)), p = stat(st.map(x => x.p90)), t = stat(st.map(x => x.onTarget));
  const rho = lam / 8 * 0.88;   // approx service time 53 min per call
  out.load[lam] = { mean: m, p90: p, onTarget: t, rho };
  console.log(String(lam).padStart(6), (rho * 100).toFixed(0).padStart(13) + '%',
    (m.mu / 60).toFixed(2).padStart(11), (p.mu / 60).toFixed(1).padStart(8), (t.mu * 100).toFixed(1).padStart(13) + '%');
}
require('fs').writeFileSync(__dirname + '/../results.json', JSON.stringify(out, null, 1));
console.log('\nwritten results.json');
