import { createWorkerTaskManager } from '../../workers/task-manager.js';
import { PARFOR_LIMITS, readPlan, numericBytes, parforError } from './parfor-data.js';

// Host-side ownership makes Stop/dispose terminate all calculation Workers explicitly.
export function createParforExecutor({ createWorker, workers = Math.min(PARFOR_LIMITS.workers, Math.max(1, (globalThis.navigator?.hardwareConcurrency || 2) - 1)) } = {}) {
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > PARFOR_LIMITS.workers) throw parforError('worker limit');
  const lanes = Array.from({ length: workers }, () => createWorkerTaskManager({ createWorker, maxQueue: 0, timeoutMs: PARFOR_LIMITS.timeoutMs,
    encode: (payload, id) => ({ type: 'parfor-task', id, ...payload }),
    decode(data, id) {
      if (data?.type !== 'parfor-task-result' || data.id !== id) return null;
      if (data.error) return { type: 'error', error: Object.assign(parforError(data.error.message || 'iteration failed'), data.error) };
      if (!(data.values instanceof Float64Array)) throw parforError('invalid chunk');
      return { type: 'result', result: data.values };
    },
  }));
  let busy = false;
  return {
    async run({ text, bounds, inputs, lang }) {
      if (busy) throw parforError('parallel region already active');
      const plan = readPlan(text), count = bounds[2] - bounds[0] + 1;
      if (!Number.isSafeInteger(count) || count < 0 || count > PARFOR_LIMITS.iterations || bounds[1] !== 1 || bounds[0] < 1 ||
          inputs.length !== plan.inputs.length || inputs.reduce((sum, value) => sum + numericBytes(value), 0) + count * plan.outputs.length * 8 > PARFOR_LIMITS.bytes) throw parforError('invalid parallel request');
      busy = true;
      try {
        const size = Math.ceil(count / workers), chunks = [];
        for (let lane = 0; lane < workers && lane * size < count; lane++) {
          const start = bounds[0] + lane * size, end = Math.min(bounds[2], start + size - 1);
          chunks.push(lanes[lane].submit({ text, start, end, inputs, lang }).then(values => {
            if (values.length !== (end - start + 1) * plan.outputs.length) throw parforError('chunk size');
            return values;
          }));
        }
        const result = new Float64Array(count * plan.outputs.length); let offset = 0;
        for (const values of await Promise.all(chunks)) { result.set(values, offset); offset += values.length; }
        return result;
      } catch (error) { lanes.forEach(lane => lane.cancelAll()); throw error; }
      finally { busy = false; }
    },
    dispose() { lanes.forEach(lane => lane.dispose()); },
  };
}
