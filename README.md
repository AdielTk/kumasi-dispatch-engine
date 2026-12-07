<h1 align="center">Kumasi Dispatch Engine</h1>

<p align="center">
  <b>Getting ambulances to people faster in Kumasi, Ghana — using algorithms instead of money</b><br>
  Now running on the real Kumasi street network: 38,955 junctions, 101,438 directed road arcs, from OpenStreetMap.
</p>

<p align="center">
  <a href="#licence"><img alt="MIT licence" src="https://img.shields.io/badge/code-MIT-blue.svg"></a>
  <a href="#licence"><img alt="ODbL data" src="https://img.shields.io/badge/data-ODbL%20OpenStreetMap-96c93d.svg"></a>
  <img alt="Node 18+" src="https://img.shields.io/badge/node-%E2%89%A518-339933.svg">
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-success.svg">
  <a href="https://github.com/AdielTk/kumasi-dispatch-engine/actions/workflows/verify.yml"><img alt="verify" src="https://github.com/AdielTk/kumasi-dispatch-engine/actions/workflows/verify.yml/badge.svg"></a>
</p>

<p align="center">
  <a href="https://AdielTk.github.io/kumasi-dispatch-engine/"><b>▶ Try the live demo</b></a> ·
  <a href="#part-1--in-plain-english"><b>Start here (plain English)</b></a> ·
  <a href="#part-2--for-the-technical-reader"><b>Technical section</b></a> ·
  <a href="docs/technical-defense.md"><b>Full write-up</b></a>
</p>

<p align="center">
  <img src="media/live-dispatch.gif" alt="Ambulances being dispatched across a map of Kumasi as emergency calls arrive" width="760">
</p>

---

# Part 1 — In plain English

*No background needed. If you want the mathematics, skip to [Part 2](#part-2--for-the-technical-reader).*

## The problem

Somebody in Kumasi collapses. Someone calls for an ambulance. How long until one arrives?

That number decides whether people live. For cardiac arrest, survival drops by roughly ten percent for every minute that passes. For a road accident or a mother bleeding after childbirth, the first hour decides almost everything. Yet Kumasi — three million people across a metropolitan area with heavy traffic — is served by a small fleet, and nobody has tested, with numbers, whether those ambulances are being used as well as they could be.

The obvious answer is "buy more ambulances." That costs money nobody has. So this project asks a different question:

> **With exactly the ambulances that already exist, how much faster could we be?**

## The three questions it answers

**1. Where should ambulances wait when nothing is happening?** Today they sit at hospitals. That seems sensible — until you notice hospitals were built where hospitals were built, not where emergencies happen. An ambulance parked at a hospital is well placed to *finish* a job and poorly placed to *start* one.

**2. When a call comes in, which ambulance should go?** The obvious answer is "the nearest one." But if several calls arrive together, sending the nearest unit to the first caller can strand the second caller with a unit across town — and the second caller might be the one dying.

**3. When several patients need blood at once, who gets which bag?** Blood types have to match, and O-negative works for everybody, which makes it precious. Give the last O-negative bag to someone who could have taken a common type and you have wasted something irreplaceable.

## What came out of it

I built a simulation of Kumasi on its **actual street map** — every road OpenStreetMap knows about, including which ones are one-way — with traffic, random emergency calls, ambulances driving, treating, delivering patients to hospital and going again. Then I ran each decision rule against the exact same emergencies and compared.

### 🟢 The biggest win came from the least clever idea

Letting an ambulance that is already driving back to base **turn around and take a new call on the way** cut average response time by **17%**. Not an algorithm. Just not making a vehicle finish a pointless journey first.

That one is worth dwelling on, because **I previously measured it as slightly harmful.** My first version of this project used a road map I built by hand from approximate coordinates. On that map, diverting units looked marginally worse. On the real street network it is the single largest improvement in the whole study. Kumasi's hospitals sit close together near the centre, so a unit heading home drives straight through the neighbourhoods where the next call is about to come from — something a hand-drawn map could not capture.

### 🔴 The clever dispatch algorithm still does nothing on a normal day

Solving "which ambulance to which call" perfectly is **no better than sending the nearest one**, on an ordinary day. The reason is almost funny: **97% of the time there is no decision to make.** Either one call is waiting and several ambulances are free, or one ambulance is free and several calls are waiting. You cannot be clever about a choice you do not have.

### 🟢 But in a disaster, that same algorithm saves the people most likely to die

Twelve casualties at once — a market fire, a bus crash. Now there are plenty of decisions to make, and the algorithm reaches **the most critically injured in 12.0 minutes instead of 18.2**. Average response barely changes. The two rules reach the same number of people equally fast; they differ in *who they reach first*.

### 🟡 Where ambulances wait matters — but only when the fleet has slack

Moving the same eight ambulances to better waiting spots raises the share of the city reachable within 8 minutes from **41% to 67%** on paper, and cuts real response time by 6.4% at six calls an hour. Push the call rate to seven and the gain disappears: once every unit is already busy, nobody is sitting at a post for its location to matter.

*(That caveat exists because a stranger on LinkedIn asked whether the result held when call volume varied through the day. It didn't. The claim was narrowed.)*

### ⚠️ And past a certain number of calls, nothing helps

Up to about six calls an hour, eight ambulances cope. At ten calls an hour the average response becomes **fifty minutes**. It is not a gradual decline, it is a cliff — and past it the only things that help are more vehicles, or getting ambulances out of hospitals faster after they drop a patient off. That second one is a paperwork problem, not a money problem.

## What you can click

The [live demo](https://AdielTk.github.io/kumasi-dispatch-engine/) runs in a browser, needs no installation, and **you can drag and zoom the map down to individual streets**:

- **Live dispatch** — watch it run on the real city. Add ambulances, raise the call rate, fire a mass-casualty incident.
- **Routing lab** — press one button and watch two ways of finding the fastest route across Kumasi. One examines almost the entire city. The other looks at a narrow corridor and gets the identical answer.
- **Blood allocation** — set the blood bank to "critical" and watch the solver decide who gets what.
- **Measured results** — every number, with how it was produced.

## What this is and isn't

The **roads are real**. Travel times, traffic, call rate and timings are still modelled — reasonable estimates, not measurements from the National Ambulance Service.

So the honest claim: **not** "ambulances in Kumasi take 14 minutes." It is "**on the real Kumasi street network with plausible traffic, these are the relative merits of different ways of running the service, and here is the code so you can check.**" Getting the remaining assumptions replaced with real data is the next step, and the most useful thing anyone reading this could contribute.

## What went wrong on the way

Almost everything useful here came out of something breaking.

**1. My first road network wasn't a city.** It had 863 junctions, no real side streets, and nearly every journey had exactly one possible route. Comparing route-finding algorithms on it proved very little. Replacing it with real OpenStreetMap data reversed one of my findings outright — see the diversion result above.

**2. My "optimal" router wasn't optimal.** A\* only guarantees the best route if its guess of the remaining distance never overshoots. I had written the city's top speed in by hand, and a rounding quirk let one road come out fractionally faster than that, silently breaking the guarantee. A test comparing every guess against the true distance caught it, off by 33 milliseconds.

**3. Ambulances teleported.** When a unit heading back to base diverted to a new call, its old "arrived at base" event stayed in the queue and fired anyway, recording that an ambulance had reached a patient it was nowhere near. Worse, it flattered the exact policy I was testing.

**4. Then the whole simulation collapsed — because it was finally correct.** With the teleporting fixed, response times jumped to two hours. Not a new bug: I had been pushing 14 calls an hour through a fleet that could handle nine. That accident is where the capacity-cliff finding came from.

**5. My headline result evaporated.** The Hungarian algorithm was meant to be the centrepiece. It did nothing. Instead of deleting it I instrumented the simulator to count what kind of decision it was being asked to make, and found that 97% of the time there was no decision at all. That measurement is what pointed me at mass-casualty incidents, where it matters enormously.

**6. The obvious next optimisation made things worse.** Weighted A\* trades route quality for speed. I assumed it was free. It returned routes up to 30% slower.

**7. I broke my own experiment and the results looked perfect.** Moving to real geometry, I made the dispatcher assign every call the instant it arrived. More realistic — and it quietly destroyed the thing being measured, because calls were never considered together. Every strategy returned *byte-identical* results. A comparison where nothing differs isn't a null result, it's a broken harness, and the giveaway was that it looked too clean.

Five of those seven surfaced only because a test or a picture disagreed with a number I already believed.

## Where this goes next

The road network is now real. The next step is real **call data** — arrival rates, locations and outcomes from the National Ambulance Service — which would turn the modelled traffic and demand into measured ones. After that, the ambitious version: deciding in real time where each ambulance should reposition *after* dropping a patient off. The full list is in [the roadmap](#roadmap) and in [CONTRIBUTING.md](CONTRIBUTING.md).

---

# Part 2 — For the technical reader

Every policy comparison uses paired replications with common random numbers: each policy faces an identical incident stream, so arrival-pattern noise cancels out of the difference.

| # | Question | Answer | Evidence |
|---|---|---|---|
| 1 | Can routing be made fast enough to re-plan constantly? | **Yes.** ALT landmarks settle **12.9× fewer nodes** than Dijkstra, still exact, 0.76 ms/query. | 400 random queries |
| 2 | What actually moves response time day to day? | **Diversion of returning units: −17.2%** (t = −8.04). Optimal assignment: +0.2% (t = 1.31), because 97.0% of dispatch rounds are degenerate. | 12 paired replications × 48 h |
| 3 | Does optimal assignment matter in a mass-casualty incident? | **Yes.** At 12 casualties, P1 mean response falls from **18.2 min to 12.0 min**. | 120 paired replications |
| 4 | Does better siting help? | **When there is slack.** −6.4% at 6 calls/h (t = −8.15), ~0 by 7 calls/h; 8-min coverage 41% → 67% on the static objective. | 10–12 paired replications per point |
| 5 | Where is the hard limit? | **Capacity.** 13.2 min at 6 calls/h, 50.5 min at 10. | load curve, 8 replications/point |

Finding 2 is the one that changed when the map became real: on the hand-built network diversion measured 1.7% *worse*, and on OpenStreetMap geometry it is the largest single effect in the study. The [technical write-up](docs/technical-defense.md) carries the full argument, the admissibility proof for a directed graph, and the bugs that had to be fixed before any of these numbers could be trusted.

## The data

The road network is a Kumasi extract of OpenStreetMap: **38,955 nodes, 101,438 directed arcs, 5,507 km of road**, covering 6.59–6.79 °N and 1.50–1.73 °W. One-way streets are honoured, so the graph is genuinely directed — 36 of 40 random node pairs have `d(s,t) ≠ d(t,s)`, with gaps up to 9.6%.

Only the largest strongly connected component is kept (38,955 of 39,464 nodes, 98.7%). The 119 separate components in the raw extract are mostly one-way pockets and mapping gaps; keeping them would let a routing query fail with no path.

Seven receiving facilities are snapped to their nearest road node, between 6 m and 105 m from the stated coordinate. 532 real OSM place names are carried through, which is why the dispatch log says "Fankyenebra" rather than "node 24334".

Rebuild it with `python3 tools/build-kumasi-network.py <ghana-roads.json> data/kumasi-network.json`.

## What's inside

```
src/graph.js    loads the OSM extract into a directed CSR graph, snaps facilities
src/algos.js    binary heap · Dijkstra (forward and reverse) · A* · bidirectional
                · ALT with forward AND backward landmark tables · Hungarian
                · Hopcroft–Karp · min-cost max-flow
src/sim.js      discrete-event simulation: arrivals, triage, dispatch, transport,
                turnaround, blood allocation
src/app.js      the interactive front end (pannable canvas map, four panels)
data/           the Kumasi road network, 4 MB (fetched at runtime)
bench/          the six scripts that produce every number in this README
tools/          the OSM extractor
docs/           technical write-up: complexity, proofs, methodology, limitations
```

## The four panels

| | |
|---|---|
| **Live dispatch** — drive the simulation on the real city: call rate, fleet size, traffic, assignment rule, where units park. Drag and zoom to street level. | **Routing lab** — race Dijkstra, A\*, bidirectional and ALT on one query and see every node each algorithm touched. |
| ![Live dispatch panel](media/dispatch.png) | ![Routing lab panel](media/routing-lab.png) |
| **Blood allocation** — minimum-cost maximum-flow over ABO/Rh compatibility. Starve the stock and watch substitution begin in cost order. | **Measured results** — the benchmark tables, with the methodology stated. |
| ![Blood allocation panel](media/blood-allocation.png) | ![Measured results panel](media/results.png) |

## The algorithms

| Problem | Algorithm | Complexity | Why this one |
|---|---|---|---|
| Shortest path | Dijkstra + binary heap with decrease-key | O((V+E) log V) | baseline, and the correctness oracle |
| Shortest path | A\*, great-circle bound | same worst case | admissible, but loose on congested networks |
| Shortest path | Bidirectional Dijkstra (forward + reverse graph) | same worst case | two half-discs beat one full disc |
| Shortest path | **ALT**, forward and backward landmark tables | 12.9× fewer expansions | the only one that survives one-way streets |
| Unit → call | **Hungarian / Kuhn–Munkres** | O(n³) | provably optimal; microseconds at fleet scale |
| Blood units → patients | **Min-cost max-flow** | O(V·E·flow) | maximise units issued, *then* minimise waste |
| Standby post siting | **p-median**: greedy + Teitz–Bart swap | NP-hard; heuristic | 67 candidates, 38,955 demand nodes |

Written from scratch in plain JavaScript with typed arrays, no libraries, so every line that produces a number can be read.

### Why a directed graph changes the mathematics

On an undirected graph, one distance table per landmark gives a valid A\* bound, because `d(u,L) = d(L,u)`. One-way streets break that. The fix is two tables per landmark — distances *from* it and *to* it — and taking the best of both bounds:

```
h(u,t) = max over landmarks L of  max( d(u,L) − d(t,L),  d(L,t) − d(L,u) )
```

Both forms follow from the triangle inequality and neither can overestimate, so A\* stays exact. Verified empirically over 26,325 node-target pairs.

## Run it

```bash
git clone https://github.com/AdielTk/kumasi-dispatch-engine.git
cd kumasi-dispatch-engine
npx serve .          # or: python3 -m http.server
```

Then open the address it prints. A plain `file://` open will **not** work — the page fetches the road network, and browsers block that over `file://`.

## Reproduce every number

No install, no dependencies. Node 18 or newer:

```bash
npm run verify        # 6 correctness checks — run this first
npm run bench:routing # shortest-path comparison, 400 queries
npm run bench:sim     # dispatch ablation + load curve
npm run bench:mci     # mass-casualty comparison
npm run bench:siting  # p-median standby posts + end-to-end validation
npm run bench:load    # does the siting gain survive changing call volume?
```

Everything is seeded. `npm run verify` proves, among other things, that the graph really is directed and that both heuristics are admissible on it — if those fail, nothing else in this repository means anything.

## Honest limitations

- **Travel times are modelled, not observed.** Free-flow speeds by road class, with congestion decaying from the city centre. No time-of-day variation, no junction delay, no turn restrictions beyond one-way tags.
- **Demand is invented.** Arrival rate, the intensity surface and the 22/41/37 priority mix are modelling choices, not Ghanaian incidence data.
- **Service times are plausible, not measured.** On-scene and handover ranges come from general EMS practice, not from Komfo Anokye.
- **Blood inventory is static** — no replenishment, shelf life, crossmatching delay or component separation.
- **Results are conditional on an assumed load.** Finding 4 fades between 6 and 7 calls an hour. The real call rate for Kumasi is unknown, so every recommendation is conditional on where true demand sits relative to capacity.
- **OSM coverage is uneven.** Residential streets are mapped densely in some neighbourhoods and sparsely in others, which biases the demand surface toward well-mapped areas.

## Roadmap

| | Next step | Difficulty | What it would buy |
|---|---|---|---|
| ✅ | ~~Real OpenStreetMap road network~~ | done | Reversed one finding and tripled the measured value of ALT |
| 1 | **Real call records** from the National Ambulance Service | depends on access | Replaces the invented demand surface |
| 2 | **Measure hospital turnaround** at Komfo Anokye | easy, high value | Handover is a third of each call's committed time |
| 3 | **Time-dependent travel times** | medium-hard | Makes the standby-post solution a function of the hour |
| 4 | **Turn restrictions and junction delay** | medium | The graph has one-way tags but no banned turns |
| 5 | **Dynamic redeployment** (maximal expected coverage) | hard | Where should each unit go after clearing a hospital? |
| 6 | **Dispatcher console** | hard | Only once 1 and 2 are done |

## Contributing

Contributions are very welcome, especially from people who know Kumasi, know EMS operations, or know operations research better than this repository does. **[CONTRIBUTING.md](CONTRIBUTING.md)** lists concrete pieces of work from a one-afternoon first issue to a publishable research project.

The highest-value contribution is not code: it is **real data**. If you have access to call records, travel times or hospital turnaround figures from Ghana, please open an issue.

## Citation

```bibtex
@software{tweneboah_koduah_kumasi_dispatch_2026,
  author  = {Tweneboah-Koduah, Adiel},
  title   = {Kumasi Dispatch Engine: algorithmic emergency response
             and blood allocation for Kumasi, Ghana},
  year    = {2026},
  url     = {https://github.com/AdielTk/kumasi-dispatch-engine},
  license = {MIT}
}
```

## Licence

**Code: MIT** — see [LICENSE](LICENSE).

**Data: ODbL.** `data/kumasi-network.json` is derived from OpenStreetMap and are licensed under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/). © OpenStreetMap contributors. If you redistribute the data or a derived database, the ODbL's share-alike terms apply to that database; the code around it stays MIT.

## Acknowledgements

Road network data © OpenStreetMap contributors, ODbL, via the Ghana road extract in [Eselase-Noble/ghmap](https://github.com/Eselase-Noble/ghmap), which pulled it from the Overpass API.

Blood group frequencies for Ghana come from [Phenotypic and Allelic Frequencies of ABO and Rh(D) Blood Antigens in Ghana: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC11669777/), *Immunity, Inflammation & Disease*, December 2024.

The algorithms are standard and the credit belongs to their authors: Dijkstra; Hart, Nilsson and Raphael for A\*; Goldberg and Harrelson for ALT; Kuhn and Munkres for the assignment algorithm; Hopcroft and Karp; and Teitz and Bart for the p-median swap heuristic.

Thanks to Essonam Maximin P., who asked on LinkedIn whether the siting result held as call volume changed through the day. It did not, and finding 4 is narrower because of it.

Built with the assistance of Claude (Anthropic). The design decisions, the framing and the responsibility for what it claims are the author's.
