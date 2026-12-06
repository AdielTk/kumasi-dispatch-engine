'use strict';
const { buildNetwork, mulberry32 } = require('../src/graph.js');
const A = require('../src/algos.js');
const net = buildNetwork();
const N = net.nodes.length;
const rnd = mulberry32(4242);
const pairs = [];
while (pairs.length < 500) { const s = Math.floor(rnd()*N), g = Math.floor(rnd()*N); if (s!==g) pairs.push([s,g]); }
function usec(fn){ const t0=process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint()-t0)/1e3; }

const alt = A.buildALT(net, 8);
const geoH = (u,t) => net.h(u,t);
const aH   = (u,t) => A.altH(alt, u, t);

const runs = [
  ['Dijkstra',            (s,g)=>A.dijkstra(net,s,g)],
  ['A* (great-circle)',   (s,g)=>A.astarH(net,s,g,geoH,1)],
  ['Bidirectional Dijkstra',(s,g)=>A.biDijkstra(net,s,g)],
  ['ALT A* (8 landmarks)',(s,g)=>A.astarH(net,s,g,aH,1)],
  ['Weighted A* w=1.5',   (s,g)=>A.astarH(net,s,g,aH,1.5)],
  ['Weighted A* w=3.0',   (s,g)=>A.astarH(net,s,g,aH,3.0)],
];
const opt = pairs.map(([s,g])=>A.dijkstra(net,s,g).cost);

console.log('Kumasi network: '+N+' nodes, '+net.edges.length+' edges, '+(net.V_MAX_MPS*3.6).toFixed(1)+' km/h speed bound');
console.log('ALT preprocessing: 8 landmarks, '+alt.prepMs+' ms, '+(alt.bytes/1024).toFixed(0)+' KB of tables');
console.log('\n500 random origin-destination queries\n');
console.log('algorithm                  settled   speedup    µs/query   mean error');
const rows=[];
for (const [name,f] of runs) {
  for (let i=0;i<60;i++) f(...pairs[i]);                       // warm up
  let exp=0, err=0, worst=0;
  const t = usec(()=>{ for (const [s,g] of pairs) exp += f(s,g).expanded; });
  pairs.forEach(([s,g],i)=>{ const c=f(s,g).cost; const e=(c-opt[i])/opt[i]; err+=e; worst=Math.max(worst,e); });
  rows.push({name, exp:exp/pairs.length, us:t/pairs.length, err:err/pairs.length*100, worst:worst*100});
}
const base = rows[0].exp;
for (const r of rows) {
  console.log(r.name.padEnd(26), r.exp.toFixed(0).padStart(7), (base/r.exp).toFixed(2).padStart(8)+'×',
    r.us.toFixed(1).padStart(11), (r.err<1e-9?'optimal':'+'+r.err.toFixed(2)+'% (worst +'+r.worst.toFixed(1)+'%)').padStart(13));
}
