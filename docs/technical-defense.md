# Kumasi Dispatch Engine — Technical Defense

Adiel Tweneboah-Koduah · second edition, December 2026

A companion to the live system. Every number here was produced by the code that runs the simulator, over repeated simulated days, with paired replications.

> **What changed in this edition.** The first edition ran on a road network built by hand from approximate landmark coordinates, and said so. This edition runs on the real Kumasi street network from OpenStreetMap: 38,955 nodes, 101,438 directed arcs. Two things followed. One-way streets made the graph directed, which invalidated the landmark heuristic as originally formulated and forced a rewrite. And one finding reversed outright: diverting ambulances that are already returning to base measured 1.7% *worse* on the synthetic map and is 17.2% *better* on the real one. Every figure below has been re-measured.

## The claim

On the real Kumasi street network, the largest single improvement available to an ambulance service with a fixed fleet is **letting units that are driving back to base turn around and take a new call on the way: 17.2% off mean response time** (t = −8.04). It is not an optimisation algorithm. It is a dispatch rule that costs nothing to adopt.

Four findings sit around it:

1. **Routing.** A\* with landmark bounds settles 12.9× fewer nodes than Dijkstra per query and still returns the exact optimum. On the synthetic network the same technique bought 6.2×.
2. **Assignment in routine operations: no measurable gain.** Solving the dispatch assignment optimally changed mean response by +0.2% (t = 1.31), because 97.0% of dispatch rounds offer no choice at all.
3. **Assignment in mass casualty: large gain.** With twelve casualties, the same algorithm reaches the most critical patients in 12.0 minutes instead of 18.2.
4. **Siting beats dispatching, while the fleet has slack.** Better standby posts cut response 6.4% at six calls an hour and nothing at seven.

The pattern: optimisation pays in the band between *nothing to choose* and *not enough to go round*. Outside that band the binding constraint is capacity, and no allocation rule argues with capacity.

## The road network

38,955 nodes, 101,438 directed arcs, 5,507 km of road, covering 6.59–6.79 °N and 1.50–1.73 °W — the Kumasi Metropolitan Area and its immediate periphery.

The data is an OpenStreetMap extract (ODbL, © OpenStreetMap contributors), taken from the Ghana-wide road dataset in `Eselase-Noble/ghmap`, which pulled it from the Overpass API across seven highway classes. `tools/build-kumasi-network.py` clips it to the bounding box, renumbers nodes, expands two-way ways into arc pairs, and keeps the largest strongly connected component.

**Why the strongly connected component matters.** The raw extract contains 119 strongly connected components. The largest holds 38,955 of 39,464 nodes (98.7%); the rest are one-way pockets and mapping gaps from which some destination cannot be reached, or which cannot be reached at all. On an undirected graph a simple connectivity check suffices. On a directed one it does not: a node can be reachable and yet unable to reach anything. Keeping those nodes would let a routing query legitimately return no path mid-simulation.

| Class | Free-flow speed | Segments |
| --- | --- | --- |
| Trunk | 70 km/h | 482 |
| Primary | 55 km/h | 299 |
| Secondary | 45 km/h | 651 |
| Tertiary | 35 km/h | 4,627 |
| Residential | 22 km/h | 45,259 |

Travel time on an arc is `length × load / free-flow speed`, where `load` rises toward the city centre on a decaying exponential, up to about 1.85× slower around Kejetia and Adum than on the periphery. A surge multiplier models peak hours.

Seven receiving facilities are snapped to their nearest road node, between 6 m and 105 m from the stated coordinate. 532 OSM place names are carried through so the dispatch log can name real neighbourhoods.

**What this geometry is, and is not.** The roads, their classes and their directions are real. The speeds, the congestion gradient and the demand surface are modelled. OSM residential coverage is uneven — densely mapped in some neighbourhoods, sparse in others — which biases the demand surface toward well-mapped areas.

## Shortest path on a directed graph

**Priority queue.** All searches run on a binary min-heap with an index array giving decrease-key in O(log V), typed arrays throughout, no allocation in the hot loop.

**Dijkstra**, O((V+E) log V), settles nodes in order of distance from the origin: a disc around the source. On this network a point-to-point query settles 19,733 nodes on average, about half the graph.

**A\* with a great-circle bound.** The heuristic divides straight-line distance by the fastest effective speed anywhere on the network:

```latex
h(u) = \frac{\mathrm{haversine}(u,t)}{V_{\max}}, \qquad V_{\max} = \max_{a \in A} \frac{\mathrm{len}_a}{\mathrm{time}_a}
```

*Admissibility.* Any path from u to t has travel time at least its road distance divided by V_max, and its road distance is at least the great-circle distance by the triangle inequality. So h never exceeds the true remaining time. Applying the same argument to a single arc gives consistency, so no node is re-settled.

V_max is computed from the network rather than written down. In the first edition it was hard-coded to the highway free-flow speed, and a per-arc congestion quirk let one edge run fractionally faster, breaking admissibility by 33 milliseconds. Deriving the bound from the graph makes the property hold by construction.

**Bidirectional Dijkstra.** Forward search follows out-arcs from the source; the reverse search follows *in*-arcs from the target. On a directed graph these are different adjacency structures, so the implementation carries both a forward and a backward CSR.

**ALT, and why one-way streets break the simple version.** On an undirected graph, one distance table per landmark suffices, because `d(u,L) = d(L,u)`. Here it does not: 36 of 40 random node pairs have `d(s,t) ≠ d(t,s)`, with gaps up to 9.6%. A heuristic built on the symmetric assumption would silently return non-optimal routes.

The directed formulation stores both trees per landmark — `d(L,·)` from a forward search and `d(·,L)` from a reverse one — and takes the best of two bounds:

```latex
h_{\mathrm{ALT}}(u,t) = \max_{L \in \mathcal{L}} \max\bigl( d(u,L) - d(t,L),\; d(L,t) - d(L,u) \bigr)
```

Both forms follow from the triangle inequality in a directed graph, the maximum of admissible bounds is admissible, and each is consistent. Twelve landmarks chosen by farthest-point selection cost 209 ms of preprocessing and 7.1 MB of tables.

## Routing benchmark

400 random origin-destination queries.

| Algorithm | Nodes settled | ms/query | Speedup | Path error |
| --- | --- | --- | --- | --- |
| Dijkstra | 19,733 | 2.90 | 1.00× | optimal |
| A\* great-circle | 9,519 | 1.86 | 2.07× | optimal |
| Bidirectional Dijkstra | 7,866 | 1.31 | 2.51× | optimal |
| **ALT A\*, 12 landmarks** | **1,524** | **0.76** | **12.94×** | **optimal** |
| Weighted ALT, w = 1.5 | 1,064 | 0.50 | 18.55× | +5.26% mean, +30.2% worst |
| Weighted ALT, w = 3.0 | 877 | 0.38 | 22.49× | +40.15% mean, +134.1% worst |

Three things worth defending.

**The great-circle heuristic is weak, and more so than it looks.** 2.07× is a poor return. The bound is denominated in free-flow kilometres while the cost function is denominated in congested minutes, so it underestimates badly everywhere traffic is slower than the maximum — which is everywhere.

**Real geometry doubled ALT's advantage.** 6.2× on the synthetic network, 12.9× here. Landmark bounds get better as the graph gets larger and more structured, which is precisely the regime real cities occupy. A method evaluated only on a toy network would have been undersold.

**Weighted A\* is a bad trade.** At w = 1.5 it settles 30% fewer nodes for a 5.3% mean and 30.2% worst-case penalty on route quality. For an ambulance that is not a trade worth making, and once ALT has tightened the bound this far there is little slack left to sell.

At 0.76 ms a query, routing is not the bottleneck: the system can evaluate every unit against every open call thousands of times a second.

## Dispatch as an assignment problem

Rows are available units, columns are open calls. For each open call, **one reverse Dijkstra** gives the travel time from every node — and therefore every ambulance — into that call. On a directed graph this is not the same computation as searching outward from the call, and using the outward search would quietly answer the wrong question.

Entries are weighted by clinical priority:

```latex
C_{ij} = w_j \cdot \bigl( \mathrm{eta}(u_i \to c_j) + \mathrm{free}(u_i) \bigr), \qquad w_{P1}=3.0,\; w_{P2}=1.5,\; w_{P3}=1.0
```

**The Hungarian algorithm**, O(n³) Kuhn–Munkres with potentials, padded to square with zero-cost dummies so surplus units or surplus calls need no special case. At fleet scale it runs in microseconds, so the optimal solution costs no more operationally than the naive one. Against exhaustive brute force on 400 random matrices it was optimal every time; greedy averaged 11.8% above optimal on those matrices.

**Baselines:** *greedy nearest* (repeatedly take the globally cheapest free pair) and *arrival order* (take calls in order, give each the nearest free unit).

**The batching window.** The dispatcher waits a few seconds before assigning, which is what allows several open calls to be solved together. This is a real design parameter, and it is the parameter that creates the opportunity for optimisation at all — see the harness failure recorded under Correctness.

## Finding 1: diversion is the largest dispatch effect

Ablation over 12 paired replications of 48 simulated hours, 6 calls an hour, 8 units. Each row adds one mechanism. Minutes.

| Policy | Mean | p90 | P1 mean | Reached in 8 min |
| --- | --- | --- | --- | --- |
| A. Nearest idle unit | 17.02 ± 0.54 | 29.0 | 20.21 | 18.8% |
| B. + divert returning units | 14.10 ± 0.23 | 23.6 | 15.03 | 23.3% |
| C. + optimal assignment | 14.13 ± 0.25 | 23.7 | 15.09 | 23.4% |
| D. Arrival order (FCFS) | 14.23 ± 0.27 | 24.4 | 14.65 | 23.1% |

Paired differences: A → B is **−2.93 min, −17.2%, t = −8.04**. B → C is +0.03 min, +0.2%, t = 1.31.

**Why this reversed.** On the synthetic network, diversion cost 1.7%: pulling a unit off its way home stripped cover from the district it was returning to. On real Kumasi geometry the opposite dominates. The seven receiving facilities cluster near the centre — three within about two kilometres of each other — so a unit returning to base drives *through* the dense core where the next call is most likely to originate. Intercepting it there is almost free; making it complete the journey first is pure waste.

This is the clearest argument in the project for using real data. The mechanism depends on where hospitals actually are relative to where demand actually is, and no hand-built approximation reproduced it.

**Why optimal assignment still does nothing.** Across 3,387 dispatch rounds, **97.0% were degenerate** — one open call, or one free unit — in which case every policy picks the same thing. Of the 100 rounds that presented a real choice, optimal strictly beat greedy on 29, by 6.6% on the objective. Multiply through and the effect disappears into the noise, which is exactly what the table shows.

## Finding 2: in a mass-casualty incident, optimal assignment reaches critical patients a third sooner

120 paired replications per scenario, 12 units available, casualties clustered within about three minutes' travel of one epicentre, priority mix skewed to 40% P1.

| Scenario | P1, optimal | P1, greedy | P1 change | Weighted objective |
| --- | --- | --- | --- | --- |
| 4 casualties | 9.59 | 10.75 | −10.8% | −4.5% ± 0.7 |
| 8 casualties | 11.72 | 15.53 | −24.5% | −10.9% ± 0.6 |
| 12 casualties | 12.01 | 18.16 | −33.9% | −14.3% ± 0.6 |
| 16 casualties | 41.16 | 42.25 | −2.6% | −1.5% ± 0.3 |

At twelve casualties the most critical patients are reached in 12.0 minutes rather than 18.2. **Mean response is nearly identical** — 15.10 against 15.17 — which is the point worth stressing: the two policies reach the same people equally fast on average and differ in *who they reach first*. Greedy sorts by distance; the optimiser sorts by clinical cost. The average hides a triage failure.

At sixteen casualties against twelve units the advantage collapses to −1.5%, and arrival-order dispatch produces the *best* weighted objective of the three. Under genuine overload, a policy that simply takes patients in order outperforms one optimising an objective it can no longer satisfy.

## Finding 3: siting helps while the fleet has slack

p-median over 67 candidate standby posts and 38,955 demand nodes, greedy construction then Teitz–Bart swap search:

```latex
\min_{S \subseteq \mathcal{C},\, |S| = p} \; \sum_{u \in V} w_u \cdot \min_{s \in S} d(s, u)
```

| Posts | At hospitals | Optimised | Improvement | 8-min coverage |
| --- | --- | --- | --- | --- |
| 4 | 12.35 min | 9.07 min | −26.5% | 27% → 52% |
| 6 | 10.25 min | 7.78 min | −24.1% | 39% → 63% |
| 8 | 10.07 min | 7.00 min | −30.5% | 41% → 67% |

The eight-post solution places units at Kumasi centre, Aboabo, Dakodwom, Pankrono, Tanoso, Gyinyase, Amoam Achiase and Breman.

**End-to-end validation.** The p-median objective is a static proxy: it assumes a unit is always available at the nearest post, which is false whenever the fleet is busy. Re-run through the full simulator on identical call streams at six calls an hour:

| Layout | Mean response | p90 | Reached in 8 min |
| --- | --- | --- | --- |
| Hospital bases | 14.12 ± 0.27 | 23.8 | 24.0% |
| Optimised posts | 13.22 ± 0.30 | 23.3 | 30.0% |

**−0.90 min, −6.4%, t = −8.15**; 8-minute responses up 6.0 percentage points, t = 6.42. The proxy promised 30.5% and delivered 6.4% — reporting the static figure alone would have overstated the result nearly fivefold.

### Finding 3b: the gain is conditional on slack

This section exists because Essonam Maximin P. asked on LinkedIn whether the siting result held when call volume varied through the day. It does not hold uniformly, and the claim was narrowed. 10 paired replications of 48 h at each point.

| Calls/hour | Hospital bases | Optimised | Change | t | 8-min coverage |
| --- | --- | --- | --- | --- | --- |
| 2 | 10.91 | 8.55 | −21.7% | −20.66 | +18.7 pts |
| 3 | 11.22 | 9.45 | −15.8% | −12.01 | +12.5 pts |
| 4 | 11.73 | 10.30 | −12.2% | −10.61 | +10.6 pts |
| 5 | 12.43 | 11.41 | −8.2% | −8.09 | +8.7 pts |
| 6 | 13.89 | 13.02 | −6.3% | −7.35 | +5.4 pts |
| 7 | 16.01 | 15.69 | −2.0% | −1.76 | +4.4 pts |
| 8 | 20.88 | 20.19 | −3.3% | −3.18 | +3.1 pts |

Under demand that varies across the day — night trough, two daytime peaks, generated by thinning a non-homogeneous Poisson process, same daily total as a flat 6/h — the gain shrinks to **−2.1%**. Restore slack and it returns, on identical demand:

| Fleet | Hospital bases | Optimised | Change | t |
| --- | --- | --- | --- | --- |
| 8 | 18.40 | 18.03 | −2.1% | −3.10 |
| 10 | 13.14 | 11.53 | −12.3% | −14.16 |
| 12 | 11.53 | 9.47 | −17.8% | −24.25 |
| 16 | 10.59 | 8.11 | −23.4% | −22.28 |

Optimised posts pay off only while units are parked at them. Under saturation none ever is, so the location of the post stops mattering. **Siting and fleet size are complements, not substitutes:** you cannot park your way out of a fleet that is too small.

On real geometry the effect fades rather than inverting, which is a softer version of what the synthetic network showed. The direction of the correction was right; its magnitude was not.

## Finding 4: capacity is a cliff

Mean response against call rate, 8 units at hospital bases, optimal assignment with diversion.

| Calls/hour | Mean | p90 | Reached in 8 min |
| --- | --- | --- | --- |
| 2 | 10.79 | 18.0 | 33.8% |
| 4 | 11.38 | 19.2 | 31.0% |
| 6 | 13.15 | 21.7 | 25.5% |
| 7 | 15.01 | 25.0 | 21.2% |
| 8 | 18.13 | 30.9 | 17.0% |
| 9 | 26.60 | 47.1 | 11.5% |
| 10 | 50.49 | 83.8 | 6.8% |

Each call commits a unit for roughly 50 minutes — travel, 4–16 minutes on scene, transport, 12–22 minutes of hospital handover, and the return. Eight units therefore clear something under ten calls an hour, and the curve turns upward as that bound approaches.

Three consequences worth stating to anyone who plans an ambulance service:

- **Averages are useless near the cliff.** Shave ten minutes off hospital turnaround and the same fleet moves back down the curve. Nothing about the vehicles changed.
- **No dispatch rule holds this line.** Everything in this study together is worth a few minutes. The cliff is worth forty.
- **Measure turnaround before buying vehicles.** Handover is a third of each call's committed time and costs a process change rather than a procurement.

## Blood allocation as a minimum-cost flow

Allocating blood is a bipartite matching under compatibility constraints with a second objective underneath: among allocations serving the same number of patients, prefer the one that wastes the least scarce stock. That pair is exactly minimum-cost maximum-flow.

**Compatibility.** A donor unit suits a recipient when the donor's antigens are a subset of the recipient's. Encoding each group as three bits (A, B, RhD) makes the test a componentwise comparison rather than a lookup table, and generalises correctly without enumeration.

**Ghanaian frequencies.** ABO from a 2024 nationwide systematic review: O 54.72%, B 21.74%, A 19.65%, AB 3.89%, with Rh(D) negative at 7.72%, combined assuming independence. The pattern O > B > A > AB differs from European distributions and matters here: Ghana has proportionally more universal-donor O stock than a model calibrated on European data would assume.

**Network.** Source → one node per blood group with capacity equal to stock; group → every compatible patient request; request → sink with capacity equal to need. Maximum flow is the greatest number of units issuable; minimum cost among maximum flows decides who gets what.

**Cost function.** A *universality penalty* rising with how precious the group is (O− 10, O+ 4, Rh-negatives 5–6, A+/B+ 2, AB+ 0), an *exact-match bonus* of −3, and an *urgency bonus* of −14 for P1 and −7 for P2. Since flow is maximised before cost is minimised, urgency does not change how many units are issued — it decides who receives them when supply is short. The universality penalty is what stops the solver spending O-negative on a patient who could have taken O-positive, a mistake that costs nothing today and a life next week.

## Correctness

A simulation that produces plausible numbers from broken code is worse than no simulation, because it is persuasive. Six checks run as a suite.

| Check | Method | Result |
| --- | --- | --- |
| The graph is genuinely directed | d(s,t) vs d(t,s) on random pairs | asymmetric on 36 of 40, up to 9.6% |
| Shortest paths agree | Dijkstra, A\*, ALT A\*, bidirectional on 120 pairs | max relative deviation 1.07e-15 |
| Great-circle bound admissible | h vs true distance, 26,325 node-target pairs | max excess 0.00 |
| ALT bound admissible | same | max excess 3.6e-12 (floating-point noise) |
| Hungarian optimal | vs exhaustive brute force, 400 matrices | identical every time |
| Hopcroft–Karp correct | vs Kuhn's algorithm, 200 graphs | identical every time |
| Min-cost max-flow correct | hand-computed instance | flow 4, cost 16, as expected |

The admissibility checks are the ones that matter, because they are properties rather than spot checks — and because a directed graph is exactly where a heuristic can be wrong in a way that still produces plausible routes.

**Four real bugs, all found by measurement rather than inspection.**

1. *The heuristic overestimated by 33 ms.* V_max hard-coded to the highway free-flow speed while a congestion quirk let one edge exceed it. Fixed by deriving V_max from the network.
2. *Diverted units teleported.* A stale arrival event marked units as reaching patients they had not reached, and it flattered the policy under test. Fixed with generation-stamped events.
3. *The simulation was run beyond its capacity.* With the teleporting fixed, mean response jumped to two hours — not a new bug but an operating point past saturation, which bug 2 had been hiding. That accident produced the capacity-cliff finding.
4. *The harness was broken in a way that looked perfect.* Moving to real geometry, dispatch was made to fire on every call arrival. More realistic, and it destroyed the batching window, so every assignment problem became 1×m and all three strategies returned **byte-identical results** — `0.00% ±0.00` down every row of the mass-casualty table. A comparison in which nothing differs is not a null result; it is a broken experiment. The tell was that it was too clean.

Bug 4 is the one worth generalising from. Bugs 1 to 3 produced wrong numbers. Bug 4 produced a wrong *experiment*, and no amount of checking the algorithms would have caught it.

## Limitations

- **Travel times are modelled, not observed.** Free-flow speeds by class with a congestion gradient. No time-of-day variation, no junction or turn delay, no banned turns beyond one-way tags.
- **Demand is invented.** Arrival rate, intensity surface and the 22/41/37 priority mix are modelling choices, not Ghanaian incidence data.
- **Service times are plausible, not measured.** From general EMS practice, not from Komfo Anokye. Handover drives everything: at 12–22 minutes it is already a third of each call's committed time, and the cliff moves sharply left if real turnaround is worse.
- **Blood inventory is static** — no replenishment, shelf life, crossmatching delay or component separation.
- **Results are conditional on an assumed load.** Finding 3b shows a policy conclusion fading between 6 and 7 calls an hour.
- **OSM coverage is uneven**, biasing the demand surface toward well-mapped neighbourhoods.
- **No cancellations, multi-unit responses, refusals, inter-facility transfers, or ambulances caught in the incidents they are responding to.**

**What the model does claim:** that on the real Kumasi street network with plausible traffic, the relative ranking of dispatch and siting policies is as measured, and that the mechanisms behind those rankings — centrally clustered hospitals making diversion valuable, degeneracy of the assignment problem under light load, the dominance of capacity — are structural rather than artefacts of the parameters.

## Questions a reviewer will ask

**"Your optimal assignment doesn't beat greedy. Why build it?"** Because it does, in the regime that kills people. Routine operations present no choice 97% of the time. Mass-casualty incidents present nothing but choice, and there it reaches critical patients a third sooner. The question is not whether an optimiser beats a heuristic on average, but what distribution of problem instances it faces and where in that distribution the stakes sit.

**"Why did a finding reverse when you changed the map?"** Because the mechanism depends on geography the synthetic map got wrong. Kumasi's hospitals cluster near the centre; a unit returning to one drives through the highest-demand part of the city. A hand-built network with evenly spread facilities cannot produce that, and did not. It is the strongest argument in this project for using real data, and the reason the first edition's claim was hedged.

**"Isn't the Hungarian algorithm overkill at this scale?"** At twenty units it runs in microseconds, so the cost is zero. The implementation detail that matters is padding rectangular matrices with zero-cost dummies.

**"Why is A\* with a straight-line heuristic so disappointing?"** The bound is in free-flow kilometres while the cost is in congested minutes. ALT fixes it by measuring the bound in the same units as the cost.

**"How do you know your results aren't noise?"** Common random numbers plus paired replications; the statistic is the per-replication paired difference. Diversion is t = −8.04, siting t = −8.15, assignment t = 1.31 — which is why the last is reported as a null.

**"Does the siting result hold at other call volumes?"** No. It fades from −21.7% at two calls an hour to about zero at seven. Finding 3b documents it. That was found after publication, because a reader asked.

**"Could this be deployed?"** Not as it stands — it is a simulation, not a dispatch console. But the diversion result needs no deployment at all. It is a rule about what a controller does when a call arrives and the nearest unit happens to be driving home empty.

**"What would falsify your main finding?"** Real travel-time data showing the return journey does not pass through high-demand areas, or real call records showing demand concentrated away from the centre. Both are testable the moment real data is available.

## Where to take it next

1. **Real call records** from the National Ambulance Service. Arrival rates by hour and day, locations, priority mix, outcomes. The demand surface stops being an assumption and the capacity cliff acquires a position on the real axis.
2. **Measure hospital turnaround** at Komfo Anokye. A week of stopwatch data would say whether the cheapest extra capacity is a vehicle or a trolley.
3. **Time-dependent travel times.** Peak-hour weights per arc, which turns routing into the time-dependent shortest-path problem and breaks the current admissibility argument — the heuristic must then bound the minimum over departure times.
4. **Turn restrictions and junction delay.** The graph honours one-way tags but not banned turns, which matters most in the congested core.
5. **Dynamic redeployment.** Where should each unit go after clearing a hospital, given where the others are? The maximal expected coverage problem, solved repeatedly. Given that diversion alone is worth 17%, this is where the remaining headroom probably sits.
6. **A dispatcher console**, only once 1 and 2 are done. A simulator that advises is useful; a console that advises wrongly is dangerous.

**The recommendation that needs none of this.** Finding 1 can be tested with the fleet that exists today: when a call arrives and the nearest unit is driving back empty, send it. Measure for a month. That costs a memo.

## Sources

- Road network: © OpenStreetMap contributors, ODbL, via the Ghana extract in [Eselase-Noble/ghmap](https://github.com/Eselase-Noble/ghmap).
- Blood group frequencies: [Phenotypic and Allelic Frequencies of ABO and Rh(D) Blood Antigens in Ghana: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC11669777/), *Immunity, Inflammation & Disease*, December 2024.
- Algorithms: Dijkstra; Hart, Nilsson and Raphael (A\*); Goldberg and Harrelson (ALT); Kuhn and Munkres; Hopcroft and Karp; Teitz and Bart (p-median).
