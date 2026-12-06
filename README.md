<h1 align="center">Kumasi Dispatch Engine</h1>

<p align="center">
  <b>Getting ambulances to people faster in Kumasi, Ghana — using algorithms instead of money</b>
</p>

<p align="center">
  <a href="#licence"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-blue.svg"></a>
  <img alt="Node 18+" src="https://img.shields.io/badge/node-%E2%89%A518-339933.svg">
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-success.svg">
  <img alt="reproducible" src="https://img.shields.io/badge/results-reproducible-6f42c1.svg">
  <a href="https://github.com/AdielTk/kumasi-dispatch-engine/actions/workflows/verify.yml"><img alt="verify" src="https://github.com/AdielTk/kumasi-dispatch-engine/actions/workflows/verify.yml/badge.svg"></a>
</p>

<p align="center">
  <a href="https://AdielTk.github.io/kumasi-dispatch-engine/"><b>▶ Try the live demo</b></a> ·
  <a href="#part-1--in-plain-english"><b>Start here (plain English)</b></a> ·
  <a href="#part-2--for-the-technical-reader"><b>Technical section</b></a> ·
  <a href="docs/technical-defense.md"><b>Full write-up</b></a>
</p>

<p align="center">
  <img src="media/live-dispatch.gif" alt="A map of Kumasi with ambulances being dispatched to emergency calls as they come in" width="760">
</p>

---

# Part 1 — In plain English

*No background needed. If you want the mathematics, skip to [Part 2](#part-2--for-the-technical-reader).*

## The problem

Somebody in Kumasi collapses. Someone calls for an ambulance. How long until one arrives?

That number decides whether people live. For cardiac arrest, survival drops by roughly ten percent for every minute that passes. For a road accident or a mother bleeding after childbirth, the first hour decides almost everything. Yet Kumasi — three million people across a metropolitan area with heavy traffic — is served by a small fleet, and nobody has ever tested, with numbers, whether those ambulances are being used as well as they could be.

The obvious answer is "buy more ambulances." That costs money nobody has. So this project asks a different question:

> **With exactly the ambulances that already exist, how much faster could we be?**

## The three questions it answers

Think of running an ambulance service as three separate decisions.

**1. Where should the ambulances wait when nothing is happening?**
Today they sit at hospitals. That seems sensible — until you notice hospitals were built where hospitals were built, not where emergencies happen. Three of Kumasi's seven are clustered within two kilometres of each other near the centre. An ambulance parked at a hospital is in a good place to *finish* a job and a poor place to *start* one.

**2. When a call comes in, which ambulance should go?**
The obvious answer is "the nearest one." But if two calls come in at once, sending the nearest ambulance to the first caller might strand the second caller with a unit across town — and the second caller might be the one who is dying. There is a well-known algorithm from the 1950s that solves this properly, and this project tests whether it actually helps.

**3. When several patients need blood at once, who gets which bag?**
Blood types have to match. O-negative works for everybody, which makes it precious — if you give the last O-negative bag to a patient who could have taken a common type, you have wasted something irreplaceable. This is a puzzle with a correct answer, and computers are good at those.

## What came out of it

I built a simulation of Kumasi — the road network, the traffic, calls coming in at random, ambulances driving, treating, delivering patients to hospital, turning around and going again. Then I ran each decision rule against the exact same emergencies, thousands of simulated hours, and compared.

Three things came out, and one of them surprised me.

### 🟢 Where ambulances wait matters enormously — and fixing it is free

Moving the same eight ambulances from hospital car parks to better-chosen waiting spots made responses **11% faster on average**, and raised the share of people reached within 8 minutes **from 39% to 48%**.

Same ambulances. Same drivers. Same fuel. They just wait somewhere else between calls.

### 🔴 The clever dispatch algorithm does nothing on a normal day

This is the result I expected to be the headline, and it isn't. On an ordinary day, solving "which ambulance to which call" perfectly is **no better than just sending the nearest one**.

I dug into why, and the reason is almost funny: **97% of the time there is no decision to make.** Either one call is waiting and several ambulances are free, or one ambulance is free and several calls are waiting. You cannot be clever about a choice you do not have.

I kept this result in the project rather than quietly deleting it. Chasing down *why* it failed is what produced the two findings either side of it.

### 🟢 But in a disaster, that same algorithm saves the people most likely to die

Change the scenario to a market fire or a bus crash — twelve casualties at once — and suddenly there are plenty of decisions to make. Now the algorithm reaches **the most critically injured patients in 11 minutes instead of 20**.

Nine minutes, for the people with the least time. It sits unused through every ordinary shift and pays for itself on the worst day of the year.

### ⚠️ And past a certain number of calls, nothing helps

<p align="center">
  <img src="media/capacity-cliff.png" alt="A graph showing response time staying flat until about eight calls an hour, then shooting upward" width="720">
</p>

Up to about six calls an hour, eight ambulances cope and responses take around twelve minutes. Push it to nine calls an hour and the average response becomes **seventy-five minutes**.

It is not a gradual decline, it is a cliff. Once every ambulance is already busy, being clever about which one to send is meaningless — there is nothing to send. Past that point the only things that help are more vehicles, or getting ambulances out of hospitals faster after they drop a patient off. That second one is a paperwork problem, not a money problem, which makes it the cheapest fix available.

## What you can click

The [live demo](https://AdielTk.github.io/kumasi-dispatch-engine/) runs in a browser, needs no installation, and is the fastest way to understand any of this:

- **Live dispatch** — watch it run. Drag the sliders to add ambulances or increase the call rate. Press the mass-casualty button and watch twelve patients appear at once.
- **Routing lab** — press one button and watch two ways of finding the fastest route across Kumasi, side by side. One of them examines almost the entire city. The other looks at a narrow corridor and gets the identical answer.
- **Blood allocation** — set the blood bank to "critical" and watch the solver decide who gets what.
- **Measured results** — the numbers, with how they were produced.

## What went wrong on the way

Almost everything useful here came out of something breaking. Six worth recording:

**1. My first road network wasn't a city.** It had 863 junctions but almost no side streets, so nearly every journey had exactly one possible route. Comparing route-finding algorithms on it proved nothing — they all found the only road. It looked fine as a table of numbers and was obviously wrong the moment I drew it on screen. Fixing it meant re-running every benchmark from scratch.

**2. My "optimal" router wasn't optimal.** The A\* algorithm only guarantees the best route if its guess of the remaining distance never overshoots. I had written the city's top speed in by hand, but a rounding quirk let one road come out fractionally faster than that — and the guarantee silently broke. A test comparing every guess against the true distance caught it: overshooting by 33 milliseconds. Small enough to never notice, large enough to invalidate the claim.

**3. Ambulances teleported.** When I let a unit heading back to base divert to a new call, its old "arrived at base" event stayed in the queue and fired anyway — recording that an ambulance had reached a patient it was nowhere near. Worse, it made the policy I was actively testing look better than it was. Fixed by tagging every event so superseded ones get thrown away.

**4. Then the whole simulation collapsed — because it was finally correct.** With the teleporting fixed, average response times jumped to two hours. That wasn't a new bug. I had been pushing 14 calls an hour through a fleet that can handle nine, so the queue had been growing all along, and bug 3 had been quietly hiding it. Picking a workable call rate instead is what led directly to the capacity-cliff finding.

**5. My headline result evaporated.** The Hungarian algorithm was meant to be the centrepiece. It did nothing. Rather than bury that, I instrumented the simulator to count what kind of decision it was actually being asked to make — and found that 97% of the time there was no decision at all. That measurement is what pointed me at mass-casualty incidents, where the algorithm turned out to matter enormously.

**6. The obvious next optimisation made things worse.** There's a standard trick for making route-finding faster by accepting slightly worse routes. I assumed it was free speed. It cost up to 30% longer routes on the worst cases, and at the more aggressive setting it was actually *slower* in wall-clock time than the gentler one. In the README because an assumption that failed is still a finding.

Four of those six surfaced only because a test or a picture disagreed with a number I already believed. If I started again, that is what I would build first.

## What this is not

It is a **simulation**, not a report on real ambulance performance. The roads are modelled on the real structure of Kumasi but the exact geometry is approximate; the traffic, the call rate and the timings are reasonable estimates, not measurements from the National Ambulance Service.

So the honest claim is narrow and specific: **not** "ambulances in Kumasi take 12.6 minutes." It is "**on a realistic model of Kumasi, parking ambulances in better places beats every clever dispatching trick, and here is the code so you can check.**"

Turning this into something a real service could trust needs real data. That is the single most useful thing anyone reading this could contribute — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Where this goes next

The next real step is replacing the modelled road network with actual map data for Kumasi, which turns every result here from "X% better than Y" into real minutes. After that, the ambitious version: deciding in real time where each ambulance should reposition *after* dropping a patient off, based on where all the others currently are. The full list, with difficulty ratings, is in [the roadmap](#roadmap) and in [CONTRIBUTING.md](CONTRIBUTING.md).

---

# Part 2 — For the technical reader

Four findings, each measured against the naive policy it replaces, using paired replications with common random numbers so that every policy faces an identical incident stream.

| # | Question | Answer | Evidence |
|---|---|---|---|
| 1 | Can routing be made fast enough to re-plan constantly? | **Yes.** ALT landmarks settle **6.2× fewer nodes** than Dijkstra and still return the exact optimum. | 500 random queries |
| 2 | Does optimal assignment beat a greedy dispatcher day to day? | **No — 0.0%, t = −0.07.** 97.0% of dispatch rounds are degenerate: one open call, or one free unit. | 16 paired replications × 48 h |
| 3 | Does it matter in a mass-casualty incident? | **Enormously.** At 12 casualties, P1 mean response falls from **20.0 min to 11.4 min**. | 200 paired replications |
| 4 | Where is the real bottleneck? | **Capacity and siting, not dispatching.** Past ~88% offered load, mean response runs from 12.4 min to 74.5 min. | load curve, 8 replications/point |

Finding 2 is reported as a null result because that is what it is. Instrumenting the simulator to measure the *shape* of every assignment problem actually solved is what produced findings 3 and 4. The [technical write-up](docs/technical-defense.md) carries the full argument, the admissibility proof, the methodology, and the two real bugs that had to be fixed before any of these numbers could be trusted.

## Why Kumasi

Ghana's second city, about three million people in the metropolitan area, served by a small emergency fleet across a congested road network with no formal dispatch optimisation. The constraints that make this interesting are the constraints that are actually there: few vehicles, long hospital turnaround, heavy central traffic, and a blood supply where the universal-donor group has to be protected rather than spent.

The model follows the real arterial structure of the city — the Accra road east through Oforikrom and KNUST, the Sunyani road west through Sofoline, the Offinso road north through Suame — with Komfo Anokye Teaching Hospital and six other receiving facilities, and Ghana-specific blood group frequencies rather than European ones.

## What's inside

```
src/graph.js    road network: 863 nodes, 1350 edges, road classes, congestion model
src/algos.js    binary heap · Dijkstra · A* · bidirectional · ALT · Hungarian
                · Hopcroft–Karp · min-cost max-flow
src/sim.js      discrete-event simulation: arrivals, triage, dispatch, transport,
                turnaround, blood allocation
src/app.js      the interactive front end (canvas map, four panels)
bench/          the five scripts that produce every number in this README
docs/           technical write-up: complexity, proofs, methodology, limitations
```

Four interactive panels, all running the same code as the benchmarks:

| | |
|---|---|
| **Live dispatch** — drive the simulation: call rate, fleet size, traffic, assignment rule, where units park. Fire a mass-casualty incident and watch the assignment solve. | **Routing lab** — race Dijkstra, A\*, bidirectional Dijkstra and ALT on one query and see every node each algorithm touched. |
| ![Live dispatch panel](media/dispatch.png) | ![Routing lab panel](media/routing-lab.png) |
| **Blood allocation** — minimum-cost maximum-flow over ABO/Rh compatibility. Starve the stock and watch substitution begin in cost order. | **Measured results** — the benchmark tables, with the methodology stated. |
| ![Blood allocation panel](media/blood-allocation.png) | ![Measured results panel](media/results.png) |

## The algorithms

| Problem | Algorithm | Complexity | Why this one |
|---|---|---|---|
| Shortest path | Dijkstra + binary heap with decrease-key | O((V+E) log V) | baseline, and the correctness oracle |
| Shortest path | A\*, great-circle bound | same worst case | admissible, but loose on congested networks |
| Shortest path | Bidirectional Dijkstra | same worst case | two half-discs beat one full disc |
| Shortest path | **ALT** (A\*, Landmarks, Triangle inequality) | same worst case, 6.2× fewer expansions | bound measured in travel time, not kilometres |
| Unit → call | **Hungarian / Kuhn–Munkres** | O(n³) | provably optimal; microseconds at fleet scale |
| Blood units → patients | **Min-cost max-flow** (successive shortest paths) | O(V·E·flow) | maximise units issued, *then* minimise waste |
| Max matching (utility) | Hopcroft–Karp | O(E√V) | cardinality check for the flow solution |
| Standby post siting | **p-median**: greedy + Teitz–Bart swap | NP-hard; heuristic | the finding that actually mattered |

All written from scratch in plain JavaScript with typed arrays, no libraries, so every line that produces a number can be read.

## Run it

**In a browser — no build step:**

```bash
git clone https://github.com/AdielTk/kumasi-dispatch-engine.git
cd kumasi-dispatch-engine
open index.html          # or: xdg-open index.html
```

`index.html` is fully self-contained. It works from the filesystem, from GitHub Pages, from anywhere.

**Rebuild it after editing `src/`:**

```bash
npm run build
```

## Reproduce every number

No install, no dependencies. Node 18 or newer:

```bash
npm run verify        # 5 correctness checks — run this first
npm run bench:routing # shortest-path comparison, 500 queries
npm run bench:sim     # dispatch ablation + load curve
npm run bench:mci     # mass-casualty comparison, 200 replications
npm run bench:siting  # p-median standby posts + end-to-end validation
npm run bench:all     # all of the above
```

Everything is seeded, so you get the same numbers printed above. `npm run verify` should print five OKs:

```
1. path agreement over 300 random pairs — max relative deviation: 6.60e-16 OK
2. admissibility check  max(h - true) = 0.00e+0 OK (never overestimates)
3. Hungarian vs brute force on 400 random matrices: OK (optimal every time)
4. Hopcroft–Karp vs Kuhn on 200 random bipartite graphs: OK (same matching size)
5. min-cost max-flow tiny instance: flow=4 cost=16 OK
```

If any of those fail, nothing else in this repository means anything.

## Honest limitations

Stated up front, because a reviewer will find them anyway:

- **The road geometry is synthetic.** Landmark coordinates are hand-placed approximations of real Kumasi localities; corridors follow the real arterial structure but are stylised; cross-streets are generated by proximity. **Absolute response times are not predictions.** Policy *comparisons on a fixed network* are the claim.
- **Travel times are modelled, not observed.** Static congestion decaying from the city centre, plus a global surge multiplier. No time-of-day variation.
- **Demand is invented.** Arrival rate, the intensity surface and the priority mix are modelling choices, not Ghanaian incidence data.
- **Service times are plausible, not measured.** On-scene and handover ranges come from general EMS practice, not from Komfo Anokye.
- **Blood inventory is static** — no replenishment, shelf life, crossmatching delay or component separation.

What the project does claim is that the *mechanisms* behind the findings — degeneracy of the assignment problem under light load, coverage loss from diverting units, the dominance of standby siting, the capacity cliff — are structural rather than artefacts of the parameters. Replacing the graph with real OpenStreetMap data is a contained change to one file, and it is [issue #1](CONTRIBUTING.md#good-first-issues).

## Roadmap

In order of what each step buys per unit of effort. Items 1 and 2 are what I intend to do next.

| | Next step | Difficulty | What it would buy |
|---|---|---|---|
| 1 | **Real OpenStreetMap road network** for Kumasi | medium | Converts every result from relative to absolute. Contained change to `src/graph.js` — but one-way streets make the graph directed, which needs forward *and* backward landmark tables for ALT. |
| 2 | **Real call records** from the National Ambulance Service | depends on access | Replaces the invented demand surface. The capacity cliff acquires a position on the real axis. |
| 3 | **Measure hospital turnaround** at Komfo Anokye | easy, high value | Handover is a third of each call's committed time. A week of stopwatch data would say whether the cheapest extra capacity is a vehicle or a trolley. |
| 4 | **Time-dependent travel times** | medium-hard | Peak-hour weights per edge. Turns routing into the time-dependent shortest-path problem and makes the standby-post solution a function of the hour. |
| 5 | **Dynamic redeployment** (maximal expected coverage) | hard | Decide where each unit repositions after clearing a hospital, given where the others are. The richest open problem here, and where the published EMS literature is most active. |
| 6 | **Dispatcher console** | hard | Only once 1 and 2 are done. A simulator that advises is useful; a console that advises wrongly is dangerous. |

One recommendation needs none of this. Finding 3 can be tested with the fleet that exists today: park the ambulances somewhere other than the hospital forecourt, measure for a month, compare. That costs a memo.

## Contributing

Contributions are very welcome, especially from people who know Kumasi, know EMS operations, or know operations research better than this repository does. **[CONTRIBUTING.md](CONTRIBUTING.md)** lists eleven concrete pieces of work, from a one-afternoon first issue to a publishable research project, each with its difficulty and what it would prove.

The highest-value contribution is not code: it is **real data**. Call records, travel times or hospital turnaround measurements from Ghana would move this from a plausible model to a usable one. If you have access to any of those, please open an issue.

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

MIT — see [LICENSE](LICENSE). Use it, fork it, build on it. If it ends up helping a real ambulance service reach someone faster, that is the entire point.

## Acknowledgements

Blood group frequencies for Ghana come from [Phenotypic and Allelic Frequencies of ABO and Rh(D) Blood Antigens in Ghana: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC11669777/), *Immunity, Inflammation & Disease*, December 2024.

The algorithms are standard and the credit belongs to their authors: Dijkstra; Hart, Nilsson and Raphael for A\*; Goldberg and Harrelson for ALT; Kuhn and Munkres for the assignment algorithm; Hopcroft and Karp; and Teitz and Bart for the p-median swap heuristic.

Built with the assistance of Claude (Anthropic). The design decisions, the framing and the responsibility for what it claims are the author's.
