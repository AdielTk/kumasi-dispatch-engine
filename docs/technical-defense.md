# Kumasi Dispatch Engine — Technical Defense

Adiel Tweneboah-Koduah · December 2026

A companion to the live system. Every number in this document was produced by the code that runs the simulator, over repeated simulated days, with paired replications.

## The claim

Moving the same eight ambulances to better standby posts cuts mean response in Kumasi by 11.0% and raises 8-minute coverage by 9.7 percentage points, at no cost. That is the largest effect this study found, and it comes from an algorithm, not a budget.

The system models emergency medical response across the Kumasi Metropolitan Area: calls arrive, a dispatcher assigns ambulances, units travel on a road network, treat, transport to a receiving facility and return, while a blood bank allocates units against compatibility constraints. Four algorithmic layers sit underneath — shortest path, assignment, facility location and minimum-cost flow — and each one is measured against the naive policy it replaces.

Four findings, each with its evidence below:

1. **Routing.** A\* with landmark bounds settles 6.2x fewer nodes than Dijkstra per query and still returns the exact optimum. Relaxing optimality on top of that buys almost nothing.
2. **Assignment in routine operations: no measurable gain.** Solving the dispatch assignment optimally changed mean response by 0.0% (t = -0.07). The reason is measurable: 97.0% of dispatch rounds offer no choice at all — one open call, or one free unit.
3. **Assignment in mass casualty: large gain.** When casualties cluster, the same algorithm reaches the most critical patients in 11.4 minutes instead of 20.0 — a 42.9% cut at twelve casualties.
4. **Siting beats dispatching.** Where units wait between calls matters more than how they are assigned, by an order of magnitude.

The third and fourth findings are the interesting pair. Optimisation pays in the band between *nothing to choose* and *not enough to go round*. Outside that band, the binding constraint is capacity, and no allocation rule can argue with it.

## The road network

The graph has 863 nodes, 1350 undirected edges and 264 km of road, and it is connected — verified by breadth-first search, which returns a single component of 863.

It is built in three stages. First, 56 landmarks are placed by hand at real Kumasi localities and receiving facilities, with approximate coordinates. Second, those landmarks are joined into corridors that follow the real arterial structure of the city: the Accra road east through Oforikrom and KNUST to Fumesua, the Sunyani road west through Sofoline to Abuakwa, the Offinso road north through Suame, the Lake Road south through Ahodwo and Kaase. Each corridor is then subdivided into waypoints roughly 190 m apart, so that travel times vary continuously along a route rather than jumping between junctions. Third, cross-streets are added: any two nodes between 80 m and 330 m apart that are not already joined get a local link, capped at two extra links per node. That last step is what turns a set of chains into a street network with genuine route alternatives, which is a precondition for any routing comparison to be meaningful.

Each edge carries a road class and a travel time.

| Class | Free-flow speed | Role |
| --- | --- | --- |
| Highway / ring | 65 km/h | Trunk roads and ring segments |
| Arterial | 42 km/h | Main city corridors |
| Collector | 27 km/h | Links between corridors |
| Local | 18 km/h | Cross-streets |

Travel time on an edge is `distance x load / free-flow speed`, where `load` is a congestion factor above 1. Load rises toward the city centre on a decaying exponential — up to about 1.85x slower around Kejetia and Adum than on the periphery — with a small fixed per-edge variation so that no two parallel routes are identical. A traffic surge multiplier on top of that models peak hours.

**What this geometry is, and is not.** The coordinates are hand-placed approximations, not surveyed GIS data, and the corridors are a stylised version of the real road layout. Travel times are modelled, not observed. The network is therefore realistic in structure — it has a dense core, radial arterials, a ragged periphery and a congestion gradient — but it is not a map of Kumasi, and no absolute response time in this document should be read as a prediction of what the National Ambulance Service would record. Every comparison in this document is *between policies on the same network*, which is exactly the comparison that survives the geometry being synthetic. Replacing the graph with an OpenStreetMap extract of Kumasi is a drop-in change: nothing above the graph layer knows where the coordinates came from.

## Shortest path: four algorithms, one answer

Every routing query returns the same travel time. The algorithms differ only in how much of the city they examine to find it, and that difference is the whole engineering argument.

**Priority queue.** All four searches run on a binary min-heap with an index array mapping each node to its heap slot, which gives decrease-key in O(log V) instead of the lazy-insertion trick that lets the heap grow to O(E). Push, pop and decrease-key are all O(log V); the heap allocates no objects in the hot loop, using typed arrays throughout.

**Dijkstra.** O((V + E) log V) with that heap. Settles nodes in order of distance from the origin, which means it explores a disc around the origin and settles roughly half the network before reaching a distant destination.

**A\* with a great-circle bound.** Same loop, ordered by `g(u) + h(u)` instead of `g(u)`. The heuristic divides the great-circle distance to the target by the fastest speed anywhere on the network:

```latex
h(u) = \frac{\mathrm{haversine}(u, t)}{V_{\max}}, \qquad V_{\max} = \max_{e \in E} \frac{v_e^{\text{free}}}{\mathrm{load}_e}
```

*Admissibility.* Let P be any path from u to t. Its travel time is the sum over its edges of `dist_e x load_e / v_e`, and each term is at least `dist_e / V_max` by the definition of V\_max. So the time of P is at least the road distance along P divided by V\_max, and the road distance along P is at least the great-circle distance from u to t by the triangle inequality. Hence h(u) never exceeds the true remaining cost. The same argument applied to a single edge gives consistency: `h(u) <= cost(u,v) + h(v)`, so no node is ever re-settled.

Note that V\_max is computed from the network rather than written down as a constant. An early version used the highway free-flow speed, 65 km/h, as the bound — and the per-edge variation let one edge run slightly faster than that, which broke admissibility by 33 milliseconds. The empirical check in the test suite caught it. Deriving the bound from the graph makes the property hold by construction, whatever the parameters.

**Bidirectional Dijkstra.** Two searches, one from each end, always expanding the smaller frontier, terminating when the two settled distances sum to at least the best path found so far. Two half-size discs have less area than one full-size disc, which is where the gain comes from.

**ALT: A\*, Landmarks, Triangle inequality.** Eight landmarks are chosen by farthest-point selection, and an exact distance table from each is precomputed. Because the graph is undirected, the triangle inequality gives a valid bound from every landmark:

```latex
h_{\text{ALT}}(u,t) = \max_{L \in \mathcal{L}} \bigl| d(L,u) - d(L,t) \bigr| \;\le\; d(u,t)
```

The maximum of several admissible bounds is admissible, and each term is consistent, so the search is still exact. This bound is far tighter than the great-circle one because it is expressed in the same currency as the cost function — actual congested travel time — rather than in free-flow kilometres. Preprocessing costs 22 ms and 54 KB of tables, and is done once at start-up.

The cost of the great-circle bound is worth naming precisely: the network's mean speed is well below V\_max, so the bound underestimates the remaining time by a large factor and the search degenerates toward Dijkstra. A heuristic is not good because it is geometrically natural; it is good when it is close to the truth.

## Routing benchmark

ALT settles 6.2x fewer nodes than Dijkstra and runs 3.3x faster per query, with no loss of optimality. 500 random origin-destination pairs on the 863-node network, measured outside the browser.

| Algorithm | Nodes settled | µs / query | Speedup | Path error |
| --- | --- | --- | --- | --- |
| Dijkstra | 441 | 78 | 1.00x | optimal |
| A\* great-circle | 308 | 69 | 1.43x | optimal |
| Bidirectional Dijkstra | 281 | 46 | 1.57x | optimal |
| ALT A\*, 8 landmarks | 71 | 24 | 6.24x | optimal |
| Weighted ALT, w = 1.5 | 62 | 18 | 7.13x | +1.77% mean, +29.8% worst |
| Weighted ALT, w = 3.0 | 56 | 28 | 7.92x | +14.1% mean, +81.6% worst |

Three things in this table are worth defending.

**The great-circle heuristic barely helps.** 1.43x is a poor return for a heuristic, and the reason is the mismatch described above: it measures free-flow kilometres against congested minutes. This is the standard failure of geometric heuristics on time-weighted road networks, and it is why production routing engines use preprocessed bounds.

**Nodes settled and wall-clock time do not move together.** ALT settles 6.2x fewer nodes but is only 3.3x faster, because each expansion now costs eight table lookups and a maximum instead of one haversine. Bidirectional Dijkstra settles more nodes than ALT yet has the cheapest per-expansion cost. Counting expansions alone would have given the wrong engineering answer; both columns are needed.

**Weighted A\* is not worth it here.** Inflating the heuristic by w makes the search w-admissible: the returned path costs at most w times the optimum. At w = 1.5 that costs 1.77% on average and up to 29.8% on the worst query, to settle nine fewer nodes. At w = 3.0 it is slower in wall-clock terms than w = 1.5, because the search now expands cheap-looking nodes it must later undo. Once ALT has tightened the bound this far, there is little slack left to trade. The honest conclusion is that the obvious next optimisation is the wrong one.

For an ambulance dispatcher the practical point is that routing is not the bottleneck: at 24 µs a query, the system can evaluate every unit against every open call thousands of times a second. The expensive decisions are the ones made with those numbers.

## Dispatch as an assignment problem

Every dispatch round asks: given the units that are free and the calls that are open, which unit goes to which call? That is the classical assignment problem, and solving it optimally is cheap.

**Building the cost matrix.** Rows are available units, columns are open calls. For each open call, one Dijkstra from the call site produces travel times to every node in the network at once — and therefore to every unit — in a single pass. With k open calls and m units that is k shortest-path computations rather than k x m, which is the right trade whenever m exceeds about three. The entry is then weighted by clinical priority:

```latex
C_{ij} = w_j \cdot \bigl( \mathrm{eta}(u_i \to c_j) + \mathrm{free}(u_i) \bigr), \qquad w_{P1}=3.0,\; w_{P2}=1.5,\; w_{P3}=1.0
```

`free(u)` is the time until a unit can start a new job, which is zero for an idle unit and for one already returning to base. The weights mean the optimiser pays triple for every minute a P1 patient waits, so it will route the nearest unit to the most critical call even when that leaves a longer trip for a delayed one.

**The Hungarian algorithm.** The implementation is the O(n³) Kuhn-Munkres method with potentials, padding rectangular instances to square with zero-cost dummy rows or columns so that surplus units or surplus calls are handled without special cases. It returns a provably minimum-cost perfect matching. At the sizes that occur here — never more than about twenty units against twenty calls — it runs in microseconds, so the optimal solution costs no more operationally than the naive one.

**Baselines.** Two naive policies are implemented for comparison, because a result is only as good as what it is measured against.

- *Greedy nearest*: repeatedly take the globally cheapest remaining unit-call pair until one side runs out. This is what a human dispatcher does under pressure, and it is not optimal — an early cheap pairing can force an expensive one later.
- *Arrival order (FCFS)*: take calls in the order they came in and give each the nearest free unit. This is what a dispatcher does when following protocol rather than judgement.

On 400 random cost matrices the Hungarian solution matched exhaustive brute force every time, and greedy came in 7.2% above optimal on average. That gap is the theoretical headroom. How much of it is realisable in a working ambulance service turns out to be a different question, and is the subject of the next two sections.

## The simulation

The simulator is discrete-event: nothing advances by time steps, and the clock jumps from one scheduled event to the next through a time-ordered heap. A day of operations costs milliseconds, which is what makes sixteen paired replications of forty-eight hours a reasonable thing to run for every configuration.

**The service cycle.** Each call takes a unit through a fixed run of states:

1. **Enroute** — travelling to the scene along the computed route.
2. **On scene** — 9 to 16 minutes for P1, 6 to 11 for P2, 4 to 8 for P3.
3. **Transport** — to the nearest receiving facility by travel time, which is already known from the dispatch computation at no extra cost.
4. **Handover** — 12 to 22 minutes of hospital turnaround.
5. **Returning** — back to the standby post, and divertible to a new call on the way if diversion is enabled.

That totals roughly 53 minutes of committed time per call, so one unit clears about 1.13 calls an hour and eight units clear about nine. That arithmetic is what the capacity finding later makes visible.

**Event invalidation.** The first version of this simulator was wrong, in a way worth recording. When a unit returning to base is diverted to a new call, its original arrive-at-base event is still sitting in the queue. It fires later, while the unit is on its way somewhere else, and the handler marks it as having arrived — recording a response time for a patient the ambulance has not reached. Response times came out flattering and the bug favoured whichever policy diverted more often, which was precisely the policy under test. The fix is a generation counter on each unit, incremented whenever a new leg starts and stamped on every event it schedules; an event whose stamp does not match is discarded. Correcting it reversed the apparent result.

**Common random numbers.** Comparing dispatch policies on independently generated call streams means most of the variance in the comparison is arrival-pattern noise rather than policy effect. Instead, the incident stream — arrival times, locations, priorities, blood needs — is generated once by a policy-independent function, and every policy is run against the identical stream. On-scene and handover durations are drawn from a generator seeded by incident id, so the same patient takes the same time to treat no matter which unit arrives or in what order events interleave. The statistic reported is then the *paired* difference per replication, whose standard error is far smaller than that of the difference of means. This is why differences under half a minute can be resolved at all.

**Demand.** Calls arrive as a Poisson process. Locations are sampled from an intensity surface decaying exponentially from the city centre with a 3.4 km scale, so the core generates most of the load. Priority mix is 22% P1, 41% P2, 37% P3. These are modelling choices, not Ghanaian incidence data, and the limitations section says what that costs.

## Finding 1: optimal assignment changes nothing in routine operations

Solving the dispatch assignment optimally instead of greedily moved mean response time by 0.0% (t = -0.07). This is a null result, it is robust, and it has a clean explanation.

Ablation over 16 paired replications of 48 simulated hours, 6 calls an hour, 8 units. Each row adds one mechanism to the row above it. Times in minutes.

| Policy | Mean | p90 | P1 mean | Reached in 8 min |
| --- | --- | --- | --- | --- |
| A. Nearest idle unit | 11.47 ± 0.23 | 21.3 | 12.22 | 40.4% |
| B. + divert returning units | 11.66 ± 0.25 | 22.4 | 11.94 | 41.7% |
| C. + optimal assignment | 11.66 ± 0.24 | 22.3 | 11.90 | 41.7% |
| D. Arrival order (FCFS) | 11.95 ± 0.31 | 23.4 | 12.02 | 41.2% |

**Why the optimiser has nothing to do.** The simulator was instrumented to record the shape of every assignment problem it actually solved. Across 3338 dispatch rounds, **97.0% were degenerate** — either one open call, or one free unit, in which case every policy picks the same thing and the Hungarian algorithm is an expensive way to write `min`. On the 100 rounds that did present a real choice, the optimal solution strictly beat greedy 12% of the time, by 11.5% on the objective. Multiply a 12% hit rate on 3% of rounds by an 11.5% effect, and the result disappears into the noise. That is exactly what the table shows.

The 7.2% theoretical gap between greedy and optimal on random cost matrices is real. It is simply not reachable from a system where calls arrive one at a time and most units are already committed.

**Diverting returning units is worse, not better.** Row A to row B costs 0.19 minutes, 1.7% (t = 2.39) — small, but consistent across replications and in the opposite direction to intuition. Pulling a unit off its way home gets it to the current call sooner, and leaves the district it was returning to cover with nobody in it. The next call there is answered from further away. Response time is not a property of individual dispatch decisions; it is a property of how the fleet is distributed in space, and a locally optimal decision can degrade that distribution. Notice that diversion does improve the P1 mean slightly (12.22 to 11.94), so the policy is not simply bad — it trades the average against the critical cases.

**What a null result is worth.** It redirects attention. If the dispatch rule cannot move the number, then the number is being set by something else — and the two sections after this one find what.

*(Arrival order, row D, is genuinely worse than both: 4.2% above row A. Ignoring proximity entirely does cost something.)*

## Finding 2: in a mass-casualty incident, optimal assignment reaches critical patients 43% sooner

When casualties arrive together, every dispatch round is non-degenerate by construction, and the Hungarian algorithm earns its keep. 200 paired replications per scenario, 12 units all available, casualties clustered within about four minutes' travel of one epicentre, priority mix skewed to 40% P1.

| Scenario | P1 mean, optimal | P1 mean, greedy | P1 change | Weighted objective |
| --- | --- | --- | --- | --- |
| 4 casualties | 6.68 min | 8.88 min | -24.8% | -7.9% ± 0.7 |
| 8 casualties | 10.30 min | 15.21 min | -32.3% | -12.5% ± 0.5 |
| 12 casualties | 11.43 min | 20.01 min | -42.9% | -17.8% ± 0.5 |
| 16 casualties | 37.81 min | 39.76 min | -4.9% | -2.1% ± 0.3 |

At twelve casualties the most critical patients are reached in 11.4 minutes rather than 20.0. For penetrating trauma or airway compromise, eight and a half minutes is not a percentage.

**Why the gain grows with size, then collapses.** Between four and twelve casualties, every extra patient adds a column to the assignment matrix and a further chance for greedy to make a locally cheap choice that strands a critical patient with a distant unit. Greedy's mean response is almost identical to optimal's throughout — 15.83 against 15.74 minutes at twelve — which is the point worth stressing: **the two policies reach the same number of people equally fast on average; they differ in who they reach first.** Greedy sorts by distance, the optimiser sorts by clinical cost. The averages hide a triage failure.

At sixteen casualties against twelve units the advantage vanishes to -2.1%. Four patients must wait for a unit to complete an entire cycle, roughly fifty minutes, and that wait swamps every difference in the initial allocation. The constraint has stopped being *which unit goes where* and become *how many units exist*. Note too that at this size arrival-order dispatch produces the lowest weighted objective of the three — under genuine overload, a policy that simply takes patients in order outperforms one optimising an objective it can no longer satisfy.

**The operational reading.** Optimal assignment is not an everyday improvement; it is a capability that lies dormant through ordinary shifts and pays out on the worst day of the year — a market fire, a tanker collision on the Accra road, a building collapse. It costs microseconds to have it ready. The live system's *Mass casualty* button runs exactly this comparison on a single instance and reports the gap.

## Finding 3: where units wait matters more than how they are assigned

Relocating the same eight ambulances to optimised standby posts cut mean response by 1.38 minutes (11.0%, t = -6.04) and raised 8-minute coverage by 9.7 percentage points (t = 9.99). No extra vehicle, crew or cedi. This is an order of magnitude more than every dispatch-rule change in this study combined.

**Formulation.** This is the p-median problem: choose p standby posts from a candidate set to minimise expected travel time to a call, where the expectation is taken over the demand surface.

```latex
\min_{S \subseteq \mathcal{C},\, |S| = p} \; \sum_{u \in V} w_u \cdot \min_{s \in S} d(s, u)
```

Here `w_u` is the call intensity at node u and `d` is congested travel time. p-median is NP-hard, so the solver uses the standard two-stage heuristic: greedy construction, adding the post that most reduces the objective at each step, followed by Teitz-Bart local search, swapping an open post for a closed one whenever that improves the objective, until no single swap helps. Candidates are the 56 named junctions and facilities. Distances come from one Dijkstra per candidate, computed once.

**Results.** Expected travel time to a call, in minutes, and the share of demand within an 8-minute drive.

| Posts | At hospitals | Optimised | Improvement | 8-min coverage |
| --- | --- | --- | --- | --- |
| 4 | 10.30 | 5.88 | -42.9% | 42% → 76% |
| 6 | 5.89 | 4.73 | -19.6% | 74% → 87% |
| 8 | 5.59 | 3.98 | -28.8% | 74% → 93% |

The eight-post solution puts units at Adum, Santasi, Suame Magazine, Oforikrom, Dichemso, Sofoline, Ahinsan and the airport road. Hospitals cluster where hospitals were historically built — three of the seven sit within two kilometres of each other around Bantama and the centre — which is a reasonable place to treat patients and a poor place to wait for them.

**End-to-end validation.** A p-median objective is a static proxy: it assumes a unit is always available at the nearest post, which is false whenever the fleet is busy. So the solution was re-run through the full simulator against identical call streams, where queueing, turnaround and diversion all apply.

| Layout | Mean response | p90 | Reached in 8 min |
| --- | --- | --- | --- |
| Hospital bases | 12.63 ± 0.44 | 24.9 | 38.8% |
| Optimised posts | 11.24 ± 0.55 | 23.9 | 48.4% |

The dynamic gain (11.0%) is smaller than the static objective suggested (28.8%), exactly as it should be — the proxy ignores the time units spend unavailable. Reporting the proxy figure alone would have overstated the result by a factor of two and a half.

**Why this is the finding to act on.** Dispatch rules change what a controller does under pressure, which requires training and holds only while attention holds. Standby posts are a standing decision, made once, that changes the geometry every subsequent call is answered from. It is also the finding most robust to the synthetic geometry: the specific posts depend on this particular network, but the *mechanism* — facilities sited for treatment are badly sited for waiting — does not.

## Finding 4: capacity is a cliff, not a slope

![Mean response time against call rate, showing the saturation cliff](../media/capacity-cliff.png)

*Simulator output. 8 replications of 48 h per point, 8 units, optimal assignment, diversion on.*

Between six and nine calls an hour, mean response goes from 12.4 to 74.5 minutes. The 90th percentile goes from 24 minutes to 137.

This is the standard behaviour of a queue approaching saturation, and the arithmetic behind it is simple. Each call commits a unit for roughly 53 minutes, so one unit clears about 1.13 calls an hour and eight clear about nine. Below that rate the fleet absorbs arrivals and waiting time is bounded; above it the queue grows for as long as the overload lasts, and response time is set by the length of the backlog rather than by distance. The dashed vertical line marks where that transition sits.

Three consequences worth stating in front of anyone who plans an ambulance service.

- **Averages are useless near the cliff.** A service running at 88% of capacity has a 36-minute mean. Shave ten minutes off hospital turnaround and it has an 18-minute mean. Nothing about the fleet changed.
- **No dispatch rule can hold this line.** The assignment optimiser, the routing engine and the siting solution together move response time by a few minutes. The cliff moves it by an hour. Past saturation, the only levers are more units, faster turnaround, or fewer calls.
- **Measure turnaround before buying vehicles.** Handover is 12-22 minutes in this model, about a third of each call's committed time. Cutting it is capacity, and it costs a process change rather than a procurement.

## Blood allocation as a minimum-cost flow

Allocating blood units to patients is a bipartite matching under compatibility constraints, with a second objective underneath: among all allocations that serve the same number of patients, prefer the one that wastes the least scarce stock. That pair of objectives is exactly a minimum-cost maximum-flow problem.

**Compatibility.** For red cells, a donor unit is compatible with a recipient when the donor's antigens are a subset of the recipient's. Encoding each group as three bits (A, B, RhD) makes the test a componentwise comparison rather than a lookup table, and it generalises correctly to the eight groups without enumeration. O-negative is compatible with everyone because its bit vector is zero; AB-positive accepts everyone because its vector is all ones.

**Ghanaian group frequencies.** ABO distribution is taken from a 2024 nationwide systematic review covering studies across all regions of Ghana: O 54.72%, B 21.74%, A 19.65%, AB 3.89%, with Rh(D) negative at 7.72%. The pattern O > B > A > AB differs from European distributions, and it matters here: Ghana has proportionally more universal-donor O stock and fewer A-group patients than a model calibrated on European data would assume. ABO and Rh are combined assuming independence, which is an approximation.

| Group | Share |  | Group | Share |
| --- | --- | --- | --- | --- |
| O+ | 50.5% |  | O- | 4.2% |
| B+ | 20.1% |  | B- | 1.7% |
| A+ | 18.1% |  | A- | 1.5% |
| AB+ | 3.6% |  | AB- | 0.3% |

**Network construction.** A source connects to a node per blood group with capacity equal to units in stock. Each group connects to every compatible patient request with capacity equal to that request's need. Each request connects to a sink with capacity equal to its need. Maximum flow is the greatest number of units that can be issued; minimum cost among maximum flows selects which units go to whom. The solver augments along shortest paths using Bellman-Ford relaxation.

**The cost function.** Each unit-to-patient edge carries a cost assembled from three terms: a *universality penalty* that rises with how precious the group is (O-negative 10, O-positive 4, Rh-negatives 5 to 6, A+ and B+ 2, AB+ 0), an *exact-match bonus* of -3, and an *urgency bonus* of -14 for P1 and -7 for P2. Since flow is maximised before cost is minimised, the urgency term does not change how many units are issued — it decides who receives them when supply is short, because serving a P1 patient is cheaper than serving a P3 one. The universality penalty is what stops the solver from spending O-negative on a patient who could have taken O-positive, a mistake that costs nothing today and costs a life next week.

The live system's blood panel runs this solver on a fresh batch each time and reports how many O-negative units were spent. At full stock the answer is zero and every patient receives an exact match. Drop the stock to critical and substitutions begin, in the order the cost function prescribes.

## Correctness

A simulation that produces plausible numbers from broken code is worse than no simulation, because it is persuasive. Five checks run as a suite, and every one must pass before any result in this document is regenerated.

| Check | Method | Result |
| --- | --- | --- |
| Shortest paths agree | Dijkstra, A\*, bidirectional Dijkstra on 300 random pairs | max relative deviation 6.6 x 10⁻¹⁶ (floating-point noise) |
| Heuristic never overestimates | h(u) compared against true distance for \~7400 node-target pairs | max excess exactly 0 |
| Hungarian is optimal | Compared against exhaustive brute force on 400 random matrices | identical every time |
| Hopcroft-Karp is correct | Matching size compared against Kuhn's algorithm on 200 random bipartite graphs | identical every time |
| Min-cost max-flow is correct | A hand-computed instance with a known answer | flow 4, cost 16, as expected |

The first two are the ones that matter most, because they are properties rather than spot checks. Three independent shortest-path implementations agreeing to machine precision on 300 random queries is strong evidence that all three are right; one wrong implementation would have to be wrong in exactly the same way as the others. And checking admissibility empirically against true distances catches heuristic bugs that no amount of reasoning about the formula will, which is precisely what happened.

**Two real bugs, both found by measurement rather than inspection.**

1. *The heuristic overestimated by 33 milliseconds.* V\_max was hard-coded to the highway free-flow speed, and the per-edge congestion multiplier could fall just below 1, letting a single edge be traversed fractionally faster than the bound. A\* was no longer guaranteed optimal. Fixed by deriving V\_max from the network.
2. *Diverted units teleported.* Described in the simulation section: a stale arrival event marked units as reaching patients they had not reached. It inflated results in favour of the policy under test. Fixed with generation-stamped events.

Both bugs produced results that looked reasonable. The second one produced results that looked *good* — it made diversion appear beneficial, which is the conclusion a reader would expect and therefore the one least likely to be questioned. The result reversed when it was fixed.

One property is enforced structurally rather than tested: the network is verified connected by breadth-first search at build time, so no route query can fail for want of a path.

## Limitations

What this model does not know, stated plainly, because a reviewer will find these anyway and it is better to have named them first.

**The geometry is synthetic.** Coordinates are hand-placed approximations of real Kumasi localities; corridors are a stylised version of the real road layout; cross-streets are generated by proximity, not surveyed. Absolute response times are therefore not predictions. Replacing the graph with an OpenStreetMap extract is a contained change and is the first thing to do with real resources.

**Travel times are modelled, not observed.** Congestion is a smooth decay from the city centre plus a fixed per-edge variation. Real Kumasi congestion is lumpy and time-of-day dependent: Suame Magazine at closing, the Kejetia approaches on market days, the Accra road at the Ejisu end. Only a static load and a global surge multiplier are modelled. Time-dependent edge weights would break the current admissibility argument and need the standard treatment for time-dependent shortest paths.

**Demand is invented.** Call rate, the exponential intensity surface and the 22/41/37 priority mix are modelling choices, not Ghanaian incidence data. The National Ambulance Service holds the real figures. Every *comparison* in this document is between policies facing the same invented demand, which is what makes the comparisons meaningful even though the demand is not.

**Service times are plausible, not measured.** On-scene and handover ranges come from general EMS practice, not from Komfo Anokye. Handover in particular drives everything: at 12-22 minutes it already consumes a third of each call's committed time, and the capacity finding is sensitive to it. If real turnaround at KATH is 45 minutes, the cliff moves sharply left.

**Blood inventory is static.** Stock does not replenish, there is no shelf life, no crossmatching delay, no distinction between whole blood and components, and no transport time from bank to theatre. The allocation mathematics is right; the inventory dynamics around it are absent.

**No cancellations, no multi-unit responses, no refusals, no inter-facility transfers, no helicopter, no traffic incidents blocking the network that an ambulance is itself caught in.**

**What the model does claim.** That on a network with a realistic topology and a plausible demand surface, the relative ranking of dispatch and siting policies is as measured, and the mechanisms behind those rankings — degeneracy of the assignment problem under light load, coverage loss from diversion, the dominance of standby siting, the capacity cliff — are structural rather than artefacts of the parameters. Those mechanisms are what would transfer to a real deployment. The specific minutes would not.

## Questions a reviewer will ask

**"Your optimal assignment doesn't beat greedy. Why build it?"** Because it does, in the regime that kills people. Routine operations present no choice to optimise 97% of the time. Mass-casualty incidents present nothing but choice, and there the same algorithm reaches critical patients 43% sooner. The right question is not whether an optimiser beats a heuristic on average, but what distribution of problem instances it faces and where in that distribution the stakes sit.

**"Isn't the Hungarian algorithm overkill at this scale?"** At twenty units it runs in microseconds, so the cost is zero and the asymptotic argument is irrelevant. It would matter at national scale: O(n³) on 500 units is still only about 10⁸ operations, so even then it holds. The implementation detail that does matter is padding rectangular matrices with zero-cost dummies, which keeps surplus units and surplus calls from needing special cases.

**"Why is A\* with a straight-line heuristic so disappointing?"** Because the heuristic is denominated in free-flow kilometres while the cost function is denominated in congested minutes. Dividing by the network's maximum speed is required for admissibility and makes the bound loose everywhere traffic is slower than that — which is everywhere. ALT fixes it by measuring the bound in the same units as the cost.

**"How do you know your results aren't noise?"** Common random numbers plus paired replications. Every policy faces an identical incident stream, and the statistic is the per-replication paired difference. The siting result has t = -6.04 on mean response and t = 9.99 on 8-minute coverage; the diversion result t = 2.39; the assignment result t = -0.07, which is why it is reported as a null rather than a small win.

**"Your map isn't real."** Correct, and stated in two places. Absolute times are not predictions. Policy *rankings* on a fixed network are, and swapping in OpenStreetMap data changes only the graph-construction file.

**"Why 8 minutes as the target?"** It is the international benchmark for life-threatening calls and makes the model comparable with published EMS literature. It is almost certainly the wrong target for Kumasi; the system reports the full response-time distribution, so any threshold can be read off it.

**"Could this actually be deployed?"** Not as it stands — it is a simulation, not a dispatch console. But the siting result needs no deployment at all. It is a recommendation about where vehicles park between calls, and it can be acted on with the fleet that exists today.

**"What would falsify your main finding?"** Real travel-time data showing that the hospitals are better distributed relative to actual demand than this model's intensity surface implies, or demand concentrated near the existing facilities rather than spread across the metropolis. Both are testable the moment real call records are available, and both are the first things worth testing.

## Where to take it next

In order of what each step buys per unit of effort.

1. **Swap in a real road network.** An OpenStreetMap extract of the Kumasi metropolis gives true geometry, real road classes and one-way restrictions. One-way streets make the graph directed, which breaks the ALT bound as formulated here — the fix is forward and backward distance tables per landmark, and it is well documented. This is the single change that converts every result from relative to absolute.
2. **Get real call records.** Arrival rates by hour and day, locations, priority mix and outcomes from the National Ambulance Service. The intensity surface stops being an assumption and the capacity cliff acquires a position on the real axis.
3. **Measure hospital turnaround.** Handover is a third of every call's committed time and nobody has to buy an ambulance to shorten it. A week of stopwatch data at KATH would tell you whether the cheapest extra capacity in the system is a vehicle or a trolley.
4. **Time-dependent travel times.** Peak-hour weights per edge, which turns routing into the time-dependent shortest-path problem and makes the standby-post solution a function of the hour — units at Suame in the morning may belong at Asokwa by evening.
5. **Dynamic redeployment.** Right now posts are static. The richer problem is deciding, every time a unit clears a hospital, which post it should return to given where the remaining units currently are. That is the maximal expected coverage problem, solved repeatedly, and it is where the published EMS literature has been most active.
6. **A dispatcher console.** Only once the layers beneath it are grounded in real data. A simulator that advises is useful; a console that advises wrongly is dangerous.

**The one recommendation that needs none of this.** Finding 3 does not depend on better data to be worth testing: park the existing ambulances somewhere other than the hospital forecourt, measure response times for a month, and compare. It costs a memo. Everything else on this list costs a project.

## Sources

- Blood group frequencies: [Phenotypic and Allelic Frequencies of ABO and Rh(D) Blood Antigens in Ghana: A Systematic Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC11669777/), *Immunity, Inflammation & Disease*, December 2024. Nationwide review across all regions of Ghana: O 54.72%, B 21.74%, A 19.65%, AB 3.89%; Rh(D) negative 7.72%.
- Every other figure in this document was produced by the simulator described above. The algorithms are textbook: Dijkstra; Hart, Nilsson and Raphael's A\*; Goldberg and Harrelson's ALT; the Kuhn-Munkres assignment algorithm; Hopcroft-Karp; successive shortest-path minimum-cost flow; and the Teitz-Bart swap heuristic for p-median.
