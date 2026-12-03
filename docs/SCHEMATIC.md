# Experimental shared schematic infrastructure

The initial electrical adapter in assets/js/schematic/layout.js exports
layoutElectrical(components). Each component has a unique string id, type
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
Additional tscircuit routing/template libraries are not yet integrated.
No existing application consumes this experimental API yet.

Validation: tests/schematic-foundation.test.mjs and tests/schematic-layout.test.mjs.
Browser visual validation, generalized ports, obstacle rerouting, multi-net
intersection diagnostics, custom symbols and full junction placement remain
pending. Do not claim support for arbitrary circuits.
