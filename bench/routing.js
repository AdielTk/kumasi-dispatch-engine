'use strict';
const G = require('../src/graph.js'); const A = require('../src/algos.js');
const net = G.loadNetworkSync();
const rnd = G.mulberry32(4242);
const pairs = [];
while (pairs.length < 400) { const a = Math.floor(rnd()*net.n), b = Math.floor(rnd()*net.n); if (a!==b) pairs.push([a,b]); }
const alt = A.buildALT(net, 12);
const hGeo = (u,t)=>net.h(u,t), hAlt = (u,t)=>A.altH(alt,u,t);
const runs = [
  ['Dijkstra',                 (s,g)=>A.astarH(net,s,g,null,1)],
  ['A* great-circle',          (s,g)=>A.astarH(net,s,g,hGeo,1)],
  ['Bidirectional Dijkstra',   (s,g)=>A.biDijkstra(net,s,g)],
  ['ALT A*, 12 landmarks',     (s,g)=>A.astarH(net,s,g,hAlt,1)],
  ['Weighted ALT, w = 1.5',    (s,g)=>A.astarH(net,s,g,hAlt,1.5)],
  ['Weighted ALT, w = 3.0',    (s,g)=>A.astarH(net,s,g,hAlt,3.0)],
];
const opt = pairs.map(([s,g])=>A.astarH(net,s,g,null,1).cost);
console.log(`Kumasi, OpenStreetMap: ${net.n} nodes, ${net.m} directed arcs, ${(net.vMax*3.6).toFixed(1)} km/h speed bound`);
console.log(`ALT preprocessing: ${alt.k} landmarks, ${alt.prepMs} ms, ${(alt.bytes/1048576).toFixed(1)} MB (forward + backward tables)`);
console.log(`\n${pairs.length} random origin-destination queries\n`);
console.log('algorithm                  settled   speedup    ms/query   mean error   worst');
const rows = [];
for (const [name, f] of runs) {
  for (let i=0;i<40;i++) f(pairs[i][0],pairs[i][1]);
  let exp=0, err=0, worst=0;
  const t0=process.hrtime.bigint();
  for (const [s,g] of pairs) exp += f(s,g).expanded;
  const ms = Number(process.hrtime.bigint()-t0)/1e6/pairs.length;
  pairs.forEach(([s,g],i)=>{ const c=f(s,g).cost; const e=(c-opt[i])/opt[i]; err+=e; worst=Math.max(worst,e); });
  rows.push({name, exp:exp/pairs.length, ms, err:err/pairs.length*100, worst:worst*100});
}
const base = rows[0].exp;
for (const r of rows) {
  console.log(r.name.padEnd(26), r.exp.toFixed(0).padStart(7), (base/r.exp).toFixed(2).padStart(8)+'x',
    r.ms.toFixed(2).padStart(11), (r.err<1e-9?'optimal':'+'+r.err.toFixed(2)+'%').padStart(13),
    (r.worst<1e-9?'':'+'+r.worst.toFixed(1)+'%').padStart(8));
}
