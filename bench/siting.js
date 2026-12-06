'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js'); const A = require('../src/algos.js');
const net = G.buildNetwork();

/* demand weights: same intensity surface the simulator samples from */
const w = net.nodes.map(n => Math.exp(-G.haversine(n.lat, n.lng, 6.6930, -1.6230) / 3400) + 0.06);
const W = w.reduce((a, b) => a + b, 0);

/* candidate standby posts: hospitals + named junctions */
const cand = net.nodes.filter(n => n.kind === 'hosp' || n.kind === 'hub').map(n => n.i);
const D = new Map();
for (const c of cand) D.set(c, A.dijkstraAll(net, c).dist);

/* expected weighted travel time from the nearest open post (p-median objective) */
function objective(posts) {
  let acc = 0;
  for (let u = 0; u < net.nodes.length; u++) {
    let best = Infinity;
    for (const p of posts) { const d = D.get(p)[u]; if (d < best) best = d; }
    acc += w[u] * best;
  }
  return acc / W;
}
/* coverage: share of demand within an 8-minute drive of some post */
function coverage(posts, limit = 8 * 60) {
  let acc = 0;
  for (let u = 0; u < net.nodes.length; u++) {
    let best = Infinity;
    for (const p of posts) { const d = D.get(p)[u]; if (d < best) best = d; }
    if (best <= limit) acc += w[u];
  }
  return acc / W;
}
/* greedy construction, then steepest-descent swap (Teitz–Bart local search) */
function solve(p) {
  const posts = [];
  for (let k = 0; k < p; k++) {
    let best = null, bestV = Infinity;
    for (const c of cand) {
      if (posts.includes(c)) continue;
      const v = objective(posts.concat([c]));
      if (v < bestV) { bestV = v; best = c; }
    }
    posts.push(best);
  }
  let cur = objective(posts), improved = true, swaps = 0;
  while (improved) {
    improved = false;
    for (let i = 0; i < posts.length && !improved; i++) {
      for (const c of cand) {
        if (posts.includes(c)) continue;
        const trial = posts.slice(); trial[i] = c;
        const v = objective(trial);
        if (v < cur - 1e-9) { posts[i] = c; cur = v; improved = true; swaps++; break; }
      }
    }
  }
  return { posts, obj: cur, swaps };
}

const hospOnly = net.nodes.filter(n => n.kind === 'hosp').map(n => n.i);
console.log('Standby-post siting · ' + cand.length + ' candidate locations · p-median with Teitz–Bart local search\n');
console.log('posts   current (hospitals)      optimised      improvement   8-min coverage');
const rows = {};
for (const p of [4, 6, 8]) {
  const curPosts = hospOnly.slice(0, Math.min(p, hospOnly.length));
  const base = objective(curPosts);
  const sol = solve(p);
  rows[p] = { base, opt: sol.obj, posts: sol.posts.map(i => net.nodes[i].name || 'road ' + i),
              covBase: coverage(curPosts), covOpt: coverage(sol.posts) };
  console.log(String(p).padStart(5),
    (base / 60).toFixed(2).padStart(16) + ' min',
    (sol.obj / 60).toFixed(2).padStart(12) + ' min',
    ((1 - sol.obj / base) * 100).toFixed(1).padStart(12) + '%',
    (coverage(curPosts) * 100).toFixed(0) + '% -> ' + (coverage(sol.posts) * 100).toFixed(0) + '%');
}
console.log('\noptimised 8-post solution:');
console.log('  ' + rows[8].posts.join(', '));

/* validate in the simulator: same incident streams, two base layouts */
console.log('\nend-to-end check in the simulator (16 paired replications, 48 h, lambda=6/h, 8 units)\n');
const sol8 = solve(8);
function stat(v) { const n = v.length, mu = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / (n - 1)); return { mu, se: sd / Math.sqrt(n) }; }
const res = { current: [], optimised: [] };
for (let i = 0; i < 16; i++) {
  const stream = S.makeStream(net, { seed: 900 + i, lambdaPerHour: 6, hours: 48 });
  for (const [k, bases] of [['current', null], ['optimised', sol8.posts]]) {
    const s = new S.Sim(net, { seed: 900 + i, script: stream, lambdaPerHour: 6, strategy: 'hungarian', bases });
    s.stepTo(54 * 3600);
    const r = s.stats();
    res[k].push({ mean: r.mean, p90: r.p90, onTarget: r.onTarget });
  }
}
console.log('layout       mean resp        p90      within 8 min');
for (const k of ['current', 'optimised']) {
  const m = stat(res[k].map(x => x.mean)), p = stat(res[k].map(x => x.p90)), t = stat(res[k].map(x => x.onTarget));
  console.log(k.padEnd(12), (m.mu / 60).toFixed(2).padStart(6) + ' ±' + (m.se / 60).toFixed(2),
    (p.mu / 60).toFixed(1).padStart(10), (t.mu * 100).toFixed(1).padStart(14) + '%');
}
const d = stat(res.current.map((c, i) => res.optimised[i].mean - c.mean));
const dt = stat(res.current.map((c, i) => res.optimised[i].onTarget - c.onTarget));
console.log('\npaired difference: ' + (d.mu / 60).toFixed(2) + ' min (' + (100 * d.mu / stat(res.current.map(x => x.mean)).mu).toFixed(1) + '%), t = ' + (d.mu / d.se).toFixed(2));
console.log('within-8-min share: ' + (dt.mu * 100).toFixed(1) + ' percentage points, t = ' + (dt.mu / dt.se).toFixed(2));
require('fs').writeFileSync(__dirname + '/../results_siting.json', JSON.stringify({ rows, posts: sol8.posts, names: rows[8].posts }, null, 1));
