'use strict';
/* Does the standby-post improvement survive changes in call volume?
   Raised by Essonam Maximin P. on LinkedIn, 6 Dec 2026. */
const G = require('../src/graph.js'); const S = require('../src/sim.js');
const net = G.loadNetworkSync();
const ctx = S.makeContext(net);
const fs = require('fs');
let POSTS = null;
try { POSTS = JSON.parse(fs.readFileSync(__dirname+'/../results-siting.json','utf8')).rows['8'].nodes; }
catch (e) { console.error('run `npm run bench:siting` first — it computes the optimised posts'); process.exit(1); }

const HOURS = 48, REPS = 10;
function stat(v){const n=v.length,mu=v.reduce((a,b)=>a+b,0)/n;const sd=Math.sqrt(v.reduce((a,b)=>a+(b-mu)**2,0)/Math.max(1,n-1));return{mu,se:sd/Math.sqrt(n)};}
function run(stream, bases, lam, fleet) {
  const s = new S.Sim(ctx,{seed:1,script:stream,lambdaPerHour:lam,strategy:'hungarian',bases,fleet});
  s.stepTo(HOURS*3600 + 8*3600);
  const r = s.stats();
  return { mean:r.mean, onTarget:r.onTarget };
}
console.log('Does the standby-post gain survive changes in call volume? (real geometry)');
console.log(REPS + ' paired replications of ' + HOURS + ' h at each rate, 8 units\n');
console.log('calls/h   hospitals   optimised    change      t       8-min cover');
for (const lam of [2,3,4,5,6,7,8]) {
  const cur=[],opt=[];
  for (let i=0;i<REPS;i++) {
    const st = S.makeStream(ctx,{seed:7000+i,lambdaPerHour:lam,hours:HOURS});
    cur.push(run(st,null,lam,8)); opt.push(run(st,POSTS,lam,8));
  }
  const c=stat(cur.map(x=>x.mean)),o=stat(opt.map(x=>x.mean));
  const d=stat(cur.map((x,i)=>opt[i].mean-x.mean));
  const dt=stat(cur.map((x,i)=>opt[i].onTarget-x.onTarget));
  console.log(String(lam).padStart(6),(c.mu/60).toFixed(2).padStart(11),(o.mu/60).toFixed(2).padStart(11),
    (100*d.mu/c.mu).toFixed(1).padStart(9)+'%',(d.mu/d.se).toFixed(2).padStart(8),
    ((dt.mu*100)>=0?'+':'')+(dt.mu*100).toFixed(1).padStart(8)+' pts');
}

/* demand that varies across the day: night trough, two daytime peaks */
function diurnal(seed, meanLam, hours) {
  const rnd = G.mulberry32(seed), cdf = ctx.cdf;
  const pick = () => { const r=rnd(); let lo=0,hi=cdf.length-1;
    while(lo<hi){const m=(lo+hi)>>1; if(cdf[m]<r)lo=m+1; else hi=m;} return lo; };
  const shape = h => { const t=(h%24)/24*2*Math.PI; return 1+0.52*Math.sin(2*t-1.9)+0.34*Math.sin(t-1.2); };
  let peak=0; for(let h=0;h<24;h+=0.1) peak=Math.max(peak,shape(h));
  const out=[]; let t=0; const T=hours*3600;
  for(;;){ t += -Math.log(1-rnd())*3600/(meanLam*peak); if(t>T)break;
    if(rnd() > shape(t/3600)/peak) continue;
    const r=rnd(); let a=0,pi=2;
    for(let i=0;i<S.PRIORITY.length;i++){a+=S.PRIORITY[i].p; if(r<=a){pi=i;break;}}
    out.push({t,node:pick(),priIdx:pi,blood:null,units:1}); }
  return out;
}
console.log('\nUnder demand that varies across the day (same daily total as a flat 6/h):\n');
console.log('units   hospitals   optimised    change      t      8-min cover');
for (const fleet of [8,10,12,16]) {
  const cur=[],opt=[];
  for (let i=0;i<REPS;i++) {
    const st = diurnal(8000+i, 6, HOURS);
    cur.push(run(st,null,6,fleet)); opt.push(run(st,POSTS,6,fleet));
  }
  const c=stat(cur.map(x=>x.mean)),o=stat(opt.map(x=>x.mean));
  const d=stat(cur.map((x,i)=>opt[i].mean-x.mean));
  const dt=stat(cur.map((x,i)=>opt[i].onTarget-x.onTarget));
  console.log(String(fleet).padStart(5),(c.mu/60).toFixed(2).padStart(11),(o.mu/60).toFixed(2).padStart(11),
    (100*d.mu/c.mu).toFixed(1).padStart(9)+'%',(d.mu/d.se).toFixed(2).padStart(7),
    ((dt.mu*100)>=0?'+':'')+(dt.mu*100).toFixed(1).padStart(7)+' pts');
}
