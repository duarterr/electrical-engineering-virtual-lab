import { ScriptError } from '../runtime/errors.js';
// Numeric-only transport and atomic merge. No generated code or browser dependency.
export const PARFOR_LIMITS = Object.freeze({ iterations: 100000, bytes: 16 * 1024 * 1024, workers: 2, maxWorkers: 32, timeoutMs: 30000, elements: 262144 });
export const parforError = detail => Object.assign(new ScriptError('parforFailed', { detail }), { message: detail });
export function validateParforWorkers(workers) {
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > PARFOR_LIMITS.maxWorkers) throw parforError('workers must be an integer from 1 to 32');
  return workers;
}
export function readPlan(text) {
  if (typeof text !== 'string' || text.length > 65536) throw parforError('plan size');
  const plan = JSON.parse(text), name = value => typeof value === 'string' && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(value);
  if (!plan || !name(plan.index) || typeof plan.body !== 'string' || !Array.isArray(plan.inputs) || !Array.isArray(plan.outputs) ||
      !plan.outputs.length || plan.outputs.length > 16 || ![...plan.inputs, ...plan.outputs].every(name) ||
      (plan.functions !== undefined && (!Array.isArray(plan.functions) || plan.functions.length > 128 || !plan.functions.every(fn => fn && name(fn.name) && typeof fn.source === 'string' && Number.isSafeInteger(fn.line) && fn.line > 0) || new Set(plan.functions.map(fn=>fn.name)).size !== plan.functions.length)) ||
      !Number.isSafeInteger(plan.line) || !Number.isSafeInteger(plan.bodyLine)) throw parforError('invalid plan');
  return plan;
}
export function numericBytes(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (value?.type === 'matrix' && value.im === null && value.re instanceof Float64Array && Number.isSafeInteger(value.rows) &&
      Number.isSafeInteger(value.cols) && value.rows >= 0 && value.cols >= 0 && value.rows * value.cols === value.re.length) return value.re.buffer.byteLength;
  throw parforError('real numerical data required');
}
export function prepareParfor(text, bounds, inputs, outputs, workers = PARFOR_LIMITS.workers) {
  validateParforWorkers(workers);
  const plan = readPlan(text);
  if (!Array.isArray(bounds) || bounds.length !== 3 || !bounds.every(Number.isSafeInteger) || bounds[0] < 1 || bounds[1] !== 1 || bounds[2] < 0) throw parforError('positive consecutive integer range required');
  const count = Math.max(0, bounds[2] - bounds[0] + 1);
  if (count > PARFOR_LIMITS.iterations || !Array.isArray(inputs) || inputs.length !== plan.inputs.length || !Array.isArray(outputs) || outputs.length !== plan.outputs.length) throw parforError('iteration or data limit');
  let bytes = count * outputs.length * 8;
  for (const value of [...inputs, ...outputs]) bytes += numericBytes(value);
  if (bytes > PARFOR_LIMITS.bytes) throw parforError('data exceeds 16 MiB');
  for (const value of outputs) {
    const scalar = typeof value === 'number';
    if (!scalar && (value.logical || value.rows !== 1 && value.cols !== 1)) throw parforError('preallocated real output vectors required');
    if (count && bounds[2] > (scalar ? 1 : value.re.length)) throw parforError('output index exceeds preallocation');
  }
  return { plan, count };
}
export function mergeParfor(outputs, bounds, values) {
  const count = Math.max(0, bounds[2] - bounds[0] + 1);
  if (!(values instanceof Float64Array) || values.length !== count * outputs.length) throw parforError('invalid result length');
  return outputs.map((value, column) => {
    if (!count) return value;
    if (typeof value === 'number') return values[column];
    const next = { ...value, re: value.re.slice(), owner: null };
    for (let i = 0; i < count; i++) next.re[bounds[0] + i - 1] = values[i * outputs.length + column];
    return next;
  });
}
