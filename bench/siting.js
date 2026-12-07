'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js'); const A = require('../src/algos.js');
const net = G.loadNetworkSync();
const ctx = S.makeContext(net);
const w = ctx.weights;
let W = 0; for (let i=0;i<net.n;i++) W += w[i];

/* forward distance from each candidate post to every node */
const cand = net.postCandidates;
console.log('p-median siting on real Kumasi geometry');
console.log(cand.length + ' candidate standby posts, ' + net.n + ' demand nodes\n');
const D = cand.map(c => A.dijkstraAll(net, c.node).dist);

function objective(idx) {
  let acc = 0;
  const best = new Float64Array(net.n).fill(Infinity);
  for (const i of idx) { const d = D[i]; for (let u=0;u<net.n;u++) if (d[u] < best[u]) best[u] = d[u]; }
  for (let u=0;u<net.n;u++) if (isFinite(best[u])) acc += w[u]*best[u];
  return acc / W;
}
function coverage(idx, limit = 480) {
  const best = new Float64Array(net.n).fill(Infinity);
  for (const i of idx) { const d = D[i]; for (let u=0;u<net.n;u++) if (d[u] < best[u]) best[u] = d[u]; }
  let acc = 0;
  for (let u=0;u<net.n;u++) if (best[u] <= limit) acc += w[u];
  return acc / W;
}
function solve(p) {
  const chosen = [];
  for (let r=0;r<p;r++) {
    let b=-1, bv=Infinity;
    for (let i=0;i<cand.length;i++) {
      if (chosen.includes(i)) continue;
      const v = objective(chosen.concat([i]));
      if (v < bv) { bv=v; b=i; }
    }
    chosen.push(b);
  }
  let cur = objective(chosen), improved = true, swaps = 0;
  while (improved) {
    improved = false;
    for (let s=0;s<chosen.length && !improved;s++) {
      for (let i=0;i<cand.length;i++) {
        if (chosen.includes(i)) continue;
        const trial = chosen.slice(); trial[s] = i;
        const v = objective(trial);
        if (v < cur - 1e-9) { chosen[s]=i; cur=v; improved=true; swaps++; break; }
      }
    }
  }
  return { chosen, obj: cur, swaps };
}
const hospIdx = cand.map((c,i)=>({c,i})).filter(x=>net.hospitals.includes(x.c.node)).map(x=>x.i);
console.log('posts   at hospitals   optimised   improvement   8-min coverage');
const rows = {};
for (const p of [4,6,8]) {
  const cur = hospIdx.slice(0, Math.min(p, hospIdx.length));
  const base = objective(cur);
  const sol = solve(p);
  rows[p] = { base, opt: sol.obj, names: sol.chosen.map(i=>cand[i].name),
              nodes: sol.chosen.map(i=>cand[i].node),
              covB: coverage(cur), covO: coverage(sol.chosen) };
  console.log(String(p).padStart(5), (base/60).toFixed(2).padStart(13)+' min',
    (sol.obj/60).toFixed(2).padStart(10)+' min', ((1-sol.obj/base)*100).toFixed(1).padStart(12)+'%',
    '   ' + (coverage(cur)*100).toFixed(0) + '% -> ' + (coverage(sol.chosen)*100).toFixed(0) + '%');
}
console.log('\noptimised 8-post solution:\n  ' + rows[8].names.join(', '));

/* end-to-end check in the simulator */
console.log('\nend-to-end in the simulator (12 paired replications, 48 h, lambda=6/h, 8 units)\n');
function stat(v){const n=v.length,mu=v.reduce((a,b)=>a+b,0)/n;const sd=Math.sqrt(v.reduce((a,b)=>a+(b-mu)**2,0)/Math.max(1,n-1));return{mu,se:sd/Math.sqrt(n)};}
const res = { current: [], optimised: [] };
for (let i=0;i<12;i++) {
  const stream = S.makeStream(ctx,{seed:900+i,lambdaPerHour:6,hours:48});
  for (const [k,bases] of [['current',null],['optimised',rows[8].nodes]]) {
    const s = new S.Sim(ctx,{seed:900+i,script:stream,lambdaPerHour:6,strategy:'hungarian',bases});
    s.stepTo(54*3600);
    const r = s.stats();
    res[k].push({mean:r.mean,p90:r.p90,onTarget:r.onTarget});
  }
}
console.log('layout       mean resp        p90      within 8 min');
for (const k of ['current','optimised']) {
  const m=stat(res[k].map(x=>x.mean)),p=stat(res[k].map(x=>x.p90)),t=stat(res[k].map(x=>x.onTarget));
  console.log(k.padEnd(12),(m.mu/60).toFixed(2).padStart(6)+' ±'+(m.se/60).toFixed(2),
    (p.mu/60).toFixed(1).padStart(10),(t.mu*100).toFixed(1).padStart(14)+'%');
}
const d=stat(res.current.map((c,i)=>res.optimised[i].mean-c.mean));
const dt=stat(res.current.map((c,i)=>res.optimised[i].onTarget-c.onTarget));
console.log('\npaired: '+(d.mu/60).toFixed(2)+' min ('+(100*d.mu/stat(res.current.map(x=>x.mean)).mu).toFixed(1)+'%), t = '+(d.mu/d.se).toFixed(2));
console.log('within-8-min: '+(dt.mu*100).toFixed(1)+' percentage points, t = '+(dt.mu/dt.se).toFixed(2));
require('fs').writeFileSync(__dirname+'/../results-siting.json', JSON.stringify({rows}, null, 1));
