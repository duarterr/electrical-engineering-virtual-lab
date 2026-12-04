# Experimental shared schematic infrastructure

The initial electrical adapter in assets/js/schematic/layout.js exports
layoutElectrical(components, {routing: 'auto'|'spice'|'astar'}). The default
tries the spice-ts layout and uses the bounded MST/A* alternative when it
reduces geometric conflicts without leaving unrouted nets. Each component has a unique string id, type
(R, L, C, V, I, D), optional displayValue string, and two ports with unique
local ids and string net identifiers. Port order is positive/negative or
anode/cathode for directional devices. Ground is net "0". The input is not
modified. The result contains positioned components, pins, orthogonal wire
segments, logical nets, bounds and warnings. No simulation is performed.

renderElectricalSvg(layout) produces static SVG using local symbol geometry.
It rejects known ambiguous layouts. Net labels are repeated at pins, including
ground; no global junction dots are used. This is not a complete schematic
editor or a guarantee of collision-free routing. Labels may overlap. The
upstream electrical heuristics are not a generic physical-domain layout.
Unsupported device types are rejected rather than losing terminals.

Original pinned MIT sources and precompiled JavaScript are under
assets/vendor/spice-ts/schematic; five tscircuit SVG assets are included
separately, with provenance. No runtime dependencies or build are required.
The tscircuit Manhattan minimum spanning tree algorithm is vendored under
assets/vendor/tscircuit/schematic-trace-solver. EEVL's own bounded A* router
uses it to select terminal pairs, detour around bodies and avoid foreign nets.
The complete upstream tscircuit solver pipeline is not included.
No existing application consumes this experimental API yet.

Validation: tests/schematic-foundation.test.mjs, tests/schematic-layout.test.mjs,
and tests/schematic-routing.test.mjs. Browser visual validation, generalized
ports, custom symbols, full junction placement and routing completeness remain
pending. Do not claim support for arbitrary circuits.
