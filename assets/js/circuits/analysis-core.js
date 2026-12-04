// Single entry point for editor analyses: op (nonlinear DC), ac (linear small-signal) and tran (linear transient).
// Pure and synchronous so Node tests and the Worker (analysis-worker.js) share one code path. Results are plain
// structured-clone data (objects, arrays, typed arrays); the caller never receives functions or class instances.
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveLinearAC} from './linear-ac.js';
import {solveLinearTransient} from './linear-transient.js';

export const ANALYSIS_KINDS = Object.freeze(['op', 'ac', 'tran']);

/**
 * @param {{kind:'op'|'ac'|'tran', netlist:string, options?:object}} request
 * @returns {{kind:string, result:object}}
 */
export function runCircuitAnalysis(request) {
  const {kind, netlist, options = {}} = request ?? {};
  if (!ANALYSIS_KINDS.includes(kind)) throw Object.assign(new TypeError(`Unknown analysis kind: ${String(kind)}`), {code: 'ANALYSIS_KIND'});
  if (typeof netlist !== 'string') throw Object.assign(new TypeError('netlist must be a string'), {code: 'ANALYSIS_INPUT'});
  const result = kind === 'op' ? solveNonlinearDC(netlist, options)
    : kind === 'ac' ? solveLinearAC(netlist, options)
    : solveLinearTransient(netlist, options);
  return {kind, result};
}
