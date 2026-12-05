// Single entry point for editor analyses: op (nonlinear DC), ac (small-signal, linearised at the operating point when the circuit has diodes/MOSFETs/BJTs) and tran (transient with Newton at every step when the circuit has diodes/MOSFETs/BJTs).
// Pure and synchronous so Node tests and the Worker (analysis-worker.js) share one code path. Results are plain
// structured-clone data (objects, arrays, typed arrays); the caller never receives functions or class instances.
import {solveNonlinearDC} from './nonlinear-dc.js';
import {solveSmallSignalAC} from './nonlinear-ac.js';
import {solveNonlinearTransient} from './nonlinear-transient.js';
import {solveDCSweep} from './dc-sweep.js';
import {expandNetlistText} from './netlist-expand.js';

export const ANALYSIS_KINDS = Object.freeze(['op', 'ac', 'tran', 'dc']);

/**
 * The netlist may use `.param` (with expressions), `.subckt` / `X` instances, `.global`, `.include` and `.lib`: they are expanded to plain
 * cards first (netlist-expand.js). `files` ({name: text}, looked up by base name) holds the library files that `.include` / `.lib` name.
 * @param {{kind:'op'|'ac'|'tran'|'dc', netlist:string, options?:object, files?:Object<string,string>}} request
 * @returns {{kind:string, result:object}}
 */
export function runCircuitAnalysis(request) {
  const {kind, options = {}, files = null} = request ?? {};
  let netlist = request?.netlist;
  if (!ANALYSIS_KINDS.includes(kind)) throw Object.assign(new TypeError(`Unknown analysis kind: ${String(kind)}`), {code: 'ANALYSIS_KIND'});
  if (typeof netlist !== 'string') throw Object.assign(new TypeError('netlist must be a string'), {code: 'ANALYSIS_INPUT'});
  const expanded = expandNetlistText(netlist, {files});
  const failed = expanded.diagnostics.find((d) => d.severity === 'error');
  if (failed) throw Object.assign(new Error(failed.message), {code: 'PARSE_ERROR', subcode: failed.code, ...(failed.line ? {lineNumber: failed.line} : {})});
  if (expanded.expanded) netlist = expanded.text;
  const result = kind === 'op' ? solveNonlinearDC(netlist, options)
    : kind === 'dc' ? solveDCSweep(netlist, options)
    : kind === 'ac' ? solveSmallSignalAC(netlist, options)
    : solveNonlinearTransient(netlist, options);
  return {kind, result};
}
