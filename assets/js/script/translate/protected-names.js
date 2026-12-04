import { indexLookup } from '../runtime/registry-index.js';
const constants = new Set(['i','j','pi','π','ans','eps','Inf','NaN','inf','nan','true','false']);
export const protectedFunctionName = name => !!indexLookup(name) || name === 'π';
export const protectedVariableName = name => protectedFunctionName(name) && !constants.has(name);
export function executableStem(filename) {
  const m = /^([\p{L}_][\p{L}\p{N}_]*)\.(m|evls|evlm)$/iu.exec(String(filename));
  return m ? m[1] : null;
}
export const conflictingFile = name => { const stem = executableStem(name); return stem !== null && protectedFunctionName(stem); };
