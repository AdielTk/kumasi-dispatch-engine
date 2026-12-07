# Contributing

Thanks for looking. This project is a simulation of emergency medical response in Kumasi, Ghana, built to test whether classical operations-research algorithms would help a real ambulance service. It is deliberately small, dependency-free and readable: every number it reports can be traced to a line of code you can open.

That makes it a good place to contribute whether you are learning algorithms, practising operations research, or you actually know something about emergency medicine in Ghana.

## Ground rules

- **No dependencies.** Not a stylistic preference — a reviewer must be able to read every line that produces a number. If something genuinely needs a library, open an issue and make the case first.
- **`npm run verify` must pass** before and after your change. If you add an algorithm, add a check to `bench/verify.js` that proves it correct against a slower, obviously-correct implementation or against brute force.
- **Numbers in the README and in `docs/` come from the benchmarks.** If your change moves them, re-run `npm run bench:all` and update both. Never hand-edit a reported figure.
- **Keep results honest.** A null result is a result. If a change you expected to help does not help, report that — finding 2 in the README is a null result and it is the most useful thing in the project.
- **Seeded randomness only.** Everything uses `mulberry32` with an explicit seed so runs are reproducible. No `Math.random()` in simulation or benchmark paths.

## Getting set up

```bash
git clone https://github.com/AdielTk/kumasi-dispatch-engine.git
cd kumasi-dispatch-engine
npm run verify        # should print 5 OKs, no install needed
open index.html       # the interactive version
npm run build         # rebuild index.html after editing src/
```

There is no bundler and no transpiler. `build.js` concatenates `src/*.js` into `index.html`. The same files run under Node for the benchmarks and in the browser for the UI, guarded by a `typeof require` check at the top of `src/sim.js`.

## Good first issues

Ordered roughly by effort. Each says what it would prove, not just what to do.

### 1. ~~Replace the synthetic road network with real OpenStreetMap data~~ — done
**Shipped December 2026.**

The network is now a real OSM extract: 38,955 nodes, 101,438 directed arcs, built by `tools/build-kumasi-network.py`. One-way streets made the graph directed, which broke the ALT bound and required forward *and* backward landmark tables — see `buildALT()` in `src/algos.js`.

It reversed a finding: diverting returning units measured 1.7% *worse* on the synthetic map and is 17.2% *better* on real geometry. Left here as a record of what changing the data was worth.

**Follow-on work that is still open:** turn restrictions and junction delay. The graph honours one-way tags but not banned turns, which matter most in the congested core.

### 2. Add time-dependent travel times
**Difficulty: medium-hard**

Congestion is currently static plus a global surge multiplier. Real Kumasi traffic is lumpy and hourly: Suame Magazine at closing, the Kejetia approaches on market days. Per-edge hourly weights turn this into the time-dependent shortest-path problem, and the admissibility argument in `docs/technical-defense.md` has to be redone — the heuristic must bound the *minimum over all departure times*.

### 3. Dynamic redeployment (maximal expected coverage)
**Difficulty: hard · the most interesting research problem here**

Standby posts are static. The richer problem: every time a unit clears a hospital, which post should it return to, given where the other units currently are? This is the maximal expected coverage location problem solved repeatedly, and it is where the published EMS literature is most active. Finding 3 suggests the payoff could be large.

### 4. Make blood inventory dynamic
**Difficulty: medium**

`src/sim.js` holds static stock: no replenishment, shelf life, crossmatching delay or component separation. Add donation arrivals and expiry and the allocation problem becomes genuinely interesting — spending O-negative today has a cost tomorrow that the current cost function only approximates with a fixed penalty.

### 5. Validate the Hungarian implementation against a second library
**Difficulty: easy · good first issue**

`bench/verify.js` checks it against brute force on matrices up to 6×6. Extend the comparison to larger instances using a reference implementation (as a dev-only script, not a runtime dependency), and add a timing curve showing the O(n³) growth.

### 6. Add a bidirectional ALT search
**Difficulty: medium**

Bidirectional Dijkstra and ALT are both implemented; combining them needs the balanced/symmetric potential function (Ikeda et al.) to stay correct. Expected to beat both. The benchmark harness in `bench/routing.js` will pick it up with one line.

### 7. Sensitivity analysis on hospital turnaround
**Difficulty: easy · high value**

Handover is 12–22 minutes and consumes a third of each call's committed time. Sweep it the way `bench/simulation.js` sweeps call rate and plot where the capacity cliff moves. This would tell a real service whether its cheapest extra capacity is a vehicle or a trolley.

### 8. Priority-weight sensitivity
**Difficulty: easy · good first issue**

P1/P2/P3 weights are 3.0/1.5/1.0 in `src/sim.js`. They were chosen, not derived. Sweep them and report how the mass-casualty advantage in finding 3 responds. If it is flat, say so.

### 9. Accessibility pass on the interface
**Difficulty: easy · good first issue**

The canvas map is invisible to screen readers and the panels have not been keyboard-tested end to end. A text summary of simulation state, proper focus order and ARIA live regions for the dispatch log would all help.

### 10. Mobile layout for the interactive version
**Difficulty: easy-medium**

The dashboard stacks to one column below 900px but the canvas is still sized for a laptop. Most people in Ghana will open this on a phone.

### 11. A real dispatcher console
**Difficulty: hard · only after 1 and 2**

A simulator that advises is useful; a console that advises wrongly is dangerous. This should not be attempted until the layers underneath it are grounded in real data.

## The contribution that matters most

**Real data.** Call records, measured travel times, or hospital turnaround figures from Ghana would do more for this project than any algorithm in the list above. The model is honest about being a model; the limitations section in the README says exactly which assumptions real data would replace.

If you work with the National Ambulance Service, Komfo Anokye Teaching Hospital, a Ghanaian university, or anywhere with access to this kind of data, please open an issue — even if you cannot share the data itself, knowing which of the assumptions are badly wrong is valuable.

## Pull requests

1. Open an issue first for anything beyond a small fix, so effort is not wasted.
2. One change per pull request.
3. Run `npm run verify`, and `npm run bench:all` if you touched anything that produces numbers.
4. Say in the description what you measured, not only what you changed.

Unhurried, constructive review. Questions are welcome at any level — if something in the code is unclear, that is a documentation bug worth reporting.

## Code style

Plain modern JavaScript, two-space indent, semicolons. Typed arrays in hot loops. Comments explain *why*, since the *what* is usually readable. Algorithm implementations carry a short header comment naming the algorithm and its complexity, so that a reader can match the code to the literature.
