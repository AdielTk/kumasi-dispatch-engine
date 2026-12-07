'use strict';
const G = require('../src/graph.js'); const S = require('../src/sim.js');
const net = G.loadNetworkSync();
const ctx = S.makeContext(net);
const HOURS = 48, SEEDS = 12, LAM = 6;

function run(opts, stream, lam) {
  const s = new S.Sim(ctx, Object.assign({ script: stream, lambdaPerHour: lam || LAM }, opts));
  s.stepTo(HOURS * 3600 + 6 * 3600);
  const r = s.stats();
  return { mean: r.mean, p90: r.p90, onTarget: r.onTarget, p1: r.byPri.P1.mean,
           served: r.served, calls: r.calls, shapes: s.shapes, gap: s.optGap };
}
function stat(v) {
  const n = v.length, mu = v.reduce((a,b)=>a+b,0)/n;
  const sd = Math.sqrt(v.reduce((a,b)=>a+(b-mu)**2,0)/Math.max(1,n-1));
  return { mu, se: sd/Math.sqrt(n) };
}
const streams = [];
for (let i=0;i<SEEDS;i++) streams.push(S.makeStream(ctx,{seed:200+i,lambdaPerHour:LAM,hours:HOURS}));

const variants = [
  ['A  nearest idle unit',        { strategy:'greedy',    divert:false }],
  ['B  + divert returning units', { strategy:'greedy',    divert:true  }],
  ['C  + optimal assignment',     { strategy:'hungarian', divert:true  }],
  ['D  arrival order (FCFS)',     { strategy:'fcfs',      divert:true  }],
];
const R = {};
for (const [name,o] of variants) R[name] = streams.map((st,i)=>run(Object.assign({seed:200+i},o),st));

console.log(`Kumasi EMS simulation on real OpenStreetMap geometry`);
console.log(`${SEEDS} paired replications of ${HOURS} h, lambda=${LAM}/h, 8 units, identical incident streams\n`);
console.log('variant                        mean resp      p90     P1 mean   within 8 min');
for (const [name] of variants) {
  const r=R[name], m=stat(r.map(x=>x.mean)), p=stat(r.map(x=>x.p90)),
        p1=stat(r.map(x=>x.p1)), t=stat(r.map(x=>x.onTarget));
  console.log(name.padEnd(30),
    (m.mu/60).toFixed(2).padStart(6)+' ±'+(m.se/60).toFixed(2),
    (p.mu/60).toFixed(1).padStart(8), (p1.mu/60).toFixed(2).padStart(10),
    (t.mu*100).toFixed(1).padStart(13)+'%');
}
function paired(a,b,key){
  const d = R[a].map((x,i)=>R[b][i][key]-x[key]);
  const s = stat(d);
  return { mu:s.mu, pct: 100*s.mu/stat(R[a].map(x=>x[key])).mu, t: s.mu/s.se };
}
console.log('\npaired differences in mean response (negative = faster):');
for (const [f,t] of [[0,1],[1,2],[0,2]]) {
  const d = paired(variants[f][0], variants[t][0], 'mean');
  console.log('  ' + variants[f][0].trim().slice(0,22).padEnd(24) + ' -> ' +
    variants[t][0].trim().slice(0,22).padEnd(24) +
    (d.mu/60).toFixed(2).padStart(7) + ' min  (' + d.pct.toFixed(1) + '%)   t = ' + d.t.toFixed(2));
}
/* how often is there actually a choice to make? */
const tally = {}; let gap = { n:0, sum:0, wins:0 };
for (const r of R['C  + optimal assignment']) {
  for (const k in r.shapes) tally[k]=(tally[k]||0)+r.shapes[k];
  if (r.gap) { gap.n+=r.gap.n; gap.sum+=r.gap.sum; gap.wins+=r.gap.wins; }
}
const tot = Object.values(tally).reduce((a,b)=>a+b,0);
console.log('\ndispatch rounds solved: ' + tot);
console.log('  degenerate (one call or one free unit): ' + (100*(tally[1]||0)/tot).toFixed(1) + '%');
console.log('  non-trivial: ' + gap.n + ', optimal strictly beat greedy on ' + gap.wins +
  ' (' + (100*gap.wins/Math.max(1,gap.n)).toFixed(1) + '%), by ' +
  (100*gap.sum/Math.max(1,gap.wins)).toFixed(1) + '% on the objective when it did');

console.log('\n=== load curve (8 units, optimal assignment) ===\n');
console.log('lambda/h   mean resp     p90    within 8 min');
for (const lam of [2,4,6,7,8,9,10]) {
  const st=[];
  for (let i=0;i<8;i++) {
    const stream = S.makeStream(ctx,{seed:300+i,lambdaPerHour:lam,hours:HOURS});
    st.push(run({seed:300+i,strategy:'hungarian'}, stream, lam));
  }
  const m=stat(st.map(x=>x.mean)), p=stat(st.map(x=>x.p90)), t=stat(st.map(x=>x.onTarget));
  console.log(String(lam).padStart(6), (m.mu/60).toFixed(2).padStart(11),
    (p.mu/60).toFixed(1).padStart(8), (t.mu*100).toFixed(1).padStart(13)+'%');
}
