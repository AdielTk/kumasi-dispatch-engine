"""Extract a routable Kumasi network from the Ghana OSM road dataset.

Input  : ghana-roads.json  (OpenStreetMap via Overpass, ODbL)
Output : kumasi-network.json  (directed, largest strongly connected component)
"""
import json, sys, math
from collections import Counter, defaultdict

SRC, OUT = sys.argv[1], sys.argv[2]
LA0, LA1, LO0, LO1 = 6.590, 6.790, -1.730, -1.500

d = json.load(open(SRC))
lat, lng, names, edges = d['lat'], d['lng'], d['names'], d['edges']
classes = d['meta']['roadClasses']
inbox = lambda i: LA0 <= lat[i] <= LA1 and LO0 <= lng[i] <= LO1

kept = [e for e in edges if inbox(e[0]) and inbox(e[1])]

# ---- renumber nodes ----
old = sorted({i for e in kept for i in (e[0], e[1])})
new = {o: n for n, o in enumerate(old)}
N = len(old)
nlat = [round(lat[o], 6) for o in old]
nlng = [round(lng[o], 6) for o in old]

# ---- directed arcs: (u, v, lengthM, classCode, nameIdx, geomIdx) ----
arcs, geoms = [], []
for u, v, lm, cc, ow, ni, geom in kept:
    gi = len(geoms)
    geoms.append([round(x, 6) for x in geom])
    a, b = new[u], new[v]
    lm = max(1.0, float(lm))
    arcs.append((a, b, lm, cc, ni, gi, 0))        # 0 = forward along geometry
    if not ow:
        arcs.append((b, a, lm, cc, ni, gi, 1))    # 1 = reverse along geometry

# ---- largest strongly connected component (iterative Tarjan) ----
adj = defaultdict(list)
for k, (a, b, *_rest) in enumerate(arcs):
    adj[a].append(b)

index = [-1] * N
low = [0] * N
onstk = bytearray(N)
stk, comp, counter = [], [-1] * N, [0]
ncomp = 0
for root in range(N):
    if index[root] != -1:
        continue
    work = [(root, 0)]
    while work:
        v, pi = work[-1]
        if pi == 0:
            index[v] = low[v] = counter[0]; counter[0] += 1
            stk.append(v); onstk[v] = 1
        recurse = False
        nb = adj[v]
        for i in range(pi, len(nb)):
            w = nb[i]
            if index[w] == -1:
                work[-1] = (v, i + 1)
                work.append((w, 0))
                recurse = True
                break
            elif onstk[w]:
                low[v] = min(low[v], index[w])
        if recurse:
            continue
        if low[v] == index[v]:
            while True:
                w = stk.pop(); onstk[w] = 0; comp[w] = ncomp
                if w == v: break
            ncomp += 1
        work.pop()
        if work:
            p = work[-1][0]
            low[p] = min(low[p], low[v])

sizes = Counter(comp)
biggest, bsize = sizes.most_common(1)[0]
print(f'nodes in bbox      : {N}')
print(f'directed arcs      : {len(arcs)}')
print(f'strongly connected components: {ncomp}  (largest {bsize} nodes, {100*bsize/N:.1f}%)')

keepn = [i for i in range(N) if comp[i] == biggest]
remap = {o: n for n, o in enumerate(keepn)}
flat = [a for a in arcs if comp[a[0]] == biggest and comp[a[1]] == biggest]

# ---- keep only geometry still referenced, renumber ----
usedg = sorted({a[5] for a in flat})
gmap = {o: n for n, o in enumerate(usedg)}
usedn = sorted({a[4] for a in flat if a[4] >= 0})
nmap = {o: n for n, o in enumerate(usedn)}

out = {
  'meta': {
    'source': 'OpenStreetMap via Overpass API, ODbL',
    'via': 'github.com/Eselase-Noble/ghmap (ghana-roads.json, generated 2026-10-27)',
    'area': 'Kumasi Metropolitan Area',
    'bbox': [LA0, LO0, LA1, LO1],
    'roadClasses': classes,
    'speedKmh': {'motorway': 90, 'trunk': 70, 'primary': 55, 'secondary': 45,
                 'tertiary': 35, 'residential': 22, 'track': 15},
  },
  'lat': [nlat[i] for i in keepn],
  'lng': [nlng[i] for i in keepn],
  'names': [names[o] for o in usedn],
  'geom': [geoms[o] for o in usedg],
  # [u, v, lengthM, classCode, nameIdx, geomIdx, reversed]
  'arcs': [[remap[a], remap[b], round(lm, 1), cc,
            (nmap[ni] if ni >= 0 else -1), gmap[gi], rv]
           for (a, b, lm, cc, ni, gi, rv) in flat],
  # real OSM place names snapped to surviving nodes
  'places': [{'name': p['name'], 'kind': p['kind'], 'node': remap[new[p['node']]]}
             for p in d['places']
             if p['node'] < len(lat) and inbox(p['node'])
             and new.get(p['node']) is not None
             and comp[new[p['node']]] == biggest],
}
json.dump(out, open(OUT, 'w'), separators=(',', ':'))

import os
print(f'kept nodes         : {len(out["lat"])}')
print(f'kept directed arcs : {len(out["arcs"])}')
undirected = sum(1 for a in flat if a[6] == 0)
print(f'one-way arcs       : {len(flat) - 2*(len(flat)-undirected)} of {len(flat)}'
      if False else f'distinct segments  : {len(usedg)}')
tot = sum(a[2] for a in flat if a[6] == 0)
print(f'road length        : {tot/1000:.1f} km')
print(f'file size          : {os.path.getsize(OUT)/1024/1024:.2f} MB')
cls = Counter(classes[a[3]] for a in flat if a[6] == 0)
print('classes            :', dict(cls))
