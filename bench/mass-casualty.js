'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js'); const A = require('../src/algos.js');
const net = G.loadNetworkSync();
const ctx = S.makeContext(net);
const REPS = 120;

function scenario(seed, k) {
  const rnd = G.mulberry32(seed);
  const c = net.postCandidates[Math.floor(rnd() * net.postCandidates.length)];
  const { dist } = A.dijkstraAll(net, c.node);
  const pool = [];
  for (let u = 0; u < net.n; u++) if (dist[u] < 180) pool.push(u);
  const use = pool.length > 3 ? pool : [c.node];
  const script = [];
  for (let i = 0; i < k; i++) {
    const r = rnd();
    script.push({ t: 60 + i * 0.01, node: use[Math.floor(rnd()*use.length)],
                  priIdx: r < 0.40 ? 0 : r < 0.80 ? 1 : 2, blood: null, units: 1 });
  }
  return script;
}
function run(strategy, script, seed) {
  const s = new S.Sim(ctx, { seed, script, strategy, batchWindow: 30, fleet: 12, lambdaPerHour: 0 });
  s.stepTo(8 * 3600);
  const rts = s.responses.map(r => r.rt);
  const w = { P1: 3, P2: 1.5, P3: 1 };
  const p1 = s.responses.filter(r => r.pri === 'P1').map(r => r.rt);
  return {
    mean: rts.reduce((a,b)=>a+b,0)/Math.max(1,rts.length),
    last: Math.max(...rts, 0),
    p1: p1.length ? p1.reduce((a,b)=>a+b,0)/p1.length : 0,
    obj: s.responses.reduce((a,r)=>a + w[r.pri]*r.rt, 0),
  };
}
function stat(v){const n=v.length,mu=v.reduce((a,b)=>a+b,0)/n;const sd=Math.sqrt(v.reduce((a,b)=>a+(b-mu)**2,0)/Math.max(1,n-1));return{mu,se:sd/Math.sqrt(n)};}

console.log('Mass-casualty response on real Kumasi geometry · 12 units available · ' + REPS + ' paired replications per size\n');
console.log('casualties  strategy       mean resp   P1 mean   last reached   weighted obj   vs greedy');
for (const k of [4, 8, 12, 16]) {
  const scripts = [];
  for (let i=0;i<REPS;i++) scripts.push(scenario(5000 + i*31 + k, k));
  const res = {};
  for (const st of ['hungarian','greedy','fcfs']) res[st] = scripts.map((sc,i)=>run(st, sc, 5000+i));
  for (const st of ['hungarian','greedy','fcfs']) {
    const m=stat(res[st].map(x=>x.mean)), p1=stat(res[st].map(x=>x.p1)),
          l=stat(res[st].map(x=>x.last)), o=stat(res[st].map(x=>x.obj));
    const d = stat(res['greedy'].map((g,i)=>(res[st][i].obj-g.obj)/Math.max(1,g.obj)));
    console.log(String(k).padStart(8),'  ', st.padEnd(12),
      (m.mu/60).toFixed(2).padStart(8), (p1.mu/60).toFixed(2).padStart(10),
      (l.mu/60).toFixed(2).padStart(13), (o.mu/60).toFixed(1).padStart(14),
      (st==='greedy' ? '—' : (d.mu*100).toFixed(2)+'% ±'+(d.se*100).toFixed(2)).padStart(16));
  }
  console.log('');
}
