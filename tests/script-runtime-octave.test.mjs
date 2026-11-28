// Compara o runtime do Script Studio com referências geradas offline pelo GNU Octave
// (tests/script-studio/octave/README.md; seção 10 de docs/SCRIPT-STUDIO.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as rt from '../assets/js/script/runtime/runtime.js';
import { cases } from './script-studio/octave/cases.mjs';

const expected = JSON.parse(readFileSync(new URL('./script-studio/octave/runtime.expected.json', import.meta.url), 'utf8'));
const num = (x) => (x === 'Inf' ? Infinity : x === '-Inf' ? -Infinity : x === 'NaN' ? NaN : x);

test('toda referência tem um caso e vice-versa', () => {
  assert.deepEqual(Object.keys(expected.results).sort(), cases.map((c) => c.id).sort());
});

// Tolerância relativa POR ELEMENTO, com piso absoluto de tol·10⁻³·escala (escala = maior |elemento|
// finito da matriz): elementos pequenos ao lado de grandes também são conferidos, e um resíduo de
// arredondamento (6e-16 onde o Octave dá 0) não reprova.
function close(a, b, scale, tol) {
  if (Number.isNaN(b)) return Number.isNaN(a);
  if (!Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-3 * scale, Number.MIN_VALUE);
}

for (const c of cases) {
  test(`Octave ${expected.octave}: ${c.id} — ${c.octave}`, () => {
    const ref = expected.results[c.id];
    const got = c.run(rt);
    const cls = rt.classOf(got);
    assert.equal(cls, ref.class, 'classe');
    assert.deepEqual(rt.sizeOf(got), ref.size, 'tamanho');
    const m = rt.toMatrix(got);
    const re = ref.re.map(num);
    const im = ref.im ? ref.im.map(num) : null;
    // Complexo com parte imaginária zero continua complexo no Script Studio (questão 4): aceito
    // quando o Octave devolve real, desde que a parte imaginária seja zero.
    if (im) assert.ok(m.im, 'esperava resultado complexo');
    else if (m.im) assert.ok(m.im.every((v) => v === 0), 'parte imaginária deveria ser zero');
    const tol = c.tol ?? 1e-12;
    const scale = Math.max(...re.concat(im || []).filter(Number.isFinite).map(Math.abs), 0);
    for (let k = 0; k < re.length; k++) {
      assert.ok(close(m.re[k], re[k], scale, tol), `re[${k}]: ${m.re[k]} ≠ ${re[k]}`);
      if (im) assert.ok(close(m.im[k], im[k], scale, tol), `im[${k}]: ${m.im[k]} ≠ ${im[k]}`);
    }
  });
}
