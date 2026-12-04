// Orthogonal wire routing for the editor view: reuses schematic/routing.js (bounded A*) with an L-shape fallback.
// Pure (no DOM). Wire vertices are interior points only; endpoints come from the ports.
import {routePair} from '../../schematic/routing.js';

const eq = (a, b) => a.x === b.x && a.y === b.y;
const dedupe = (pts) => pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1]));
/** Remove collinear middle points. */
export function simplify(pts) {
  const out = dedupe(pts);
  return out.filter((p, i) => i === 0 || i === out.length - 1 ||
    !((out[i - 1].x === p.x && p.x === out[i + 1].x) || (out[i - 1].y === p.y && p.y === out[i + 1].y)));
}
/** L-shaped fallback: horizontal first, then vertical. Returns the interior vertices. */
export function lShapeVertices(a, b) {
  if (a.x === b.x || a.y === b.y) return [];
  return [{x: b.x, y: a.y}];
}
/**
 * Route between points `a` and `b`. rects: [{x,y,width,height}] obstacles (component boxes); foreignPins: other ports
 * to avoid. Returns {vertices, routed:boolean} (routed=false when the L-shape fallback was used).
 */
export function routeVertices(a, b, rects = [], foreignPins = [], {clearance = 10, maxNodes = 20000} = {}) {
  try {
    const segs = routePair(a, b, rects, [], foreignPins, {clearance, maxNodes});
    if (segs && segs.length) {
      const pts = simplify([{x: segs[0].x1, y: segs[0].y1}, ...segs.map((s) => ({x: s.x2, y: s.y2}))]);
      if (pts.every((p) => Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y))) return {vertices: pts.slice(1, -1), routed: true};
    }
  } catch { /* fall through to the L-shape */ }
  return {vertices: lShapeVertices(a, b), routed: false};
}
