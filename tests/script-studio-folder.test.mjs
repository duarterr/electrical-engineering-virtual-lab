import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTarget, renameStrategy, folderNameOf, shouldRefresh, REFRESH_MIN_MS, copyName } from '../experiments/script-studio/folder-core.js';

test('validateTarget: regras do files-core, extensão herdada e colisão sem diferenciar caixa', () => {
  const taken = ['a.evls', 'B.m', 'c.txt'];
  assert.deepEqual(validateTarget('novo.evls', 'a.evls', taken), { ok: true, name: 'novo.evls' });
  assert.deepEqual(validateTarget('  novo  ', 'a.m', taken), { ok: true, name: 'novo.m' }); // herda a extensão
  assert.deepEqual(validateTarget('novo', 'a.evlm', taken), { ok: true, name: 'novo.evlm' });
  assert.equal(validateTarget('', 'a.evls', taken).error, 'empty');
  assert.equal(validateTarget('a/b.evls', 'a.evls', taken).error, 'chars');
  assert.equal(validateTarget('.oculto.evls', 'a.evls', taken).error, 'dots');
  assert.equal(validateTarget('x'.repeat(90), 'a.evls', taken).error, 'tooLong');
  assert.equal(validateTarget('b.M', 'a.evls', taken).error, 'exists');
  assert.equal(validateTarget('B.m', 'a.evls', taken).error, 'exists');
  assert.equal(validateTarget('a.evls', 'a.evls', taken).error, 'same');
  assert.deepEqual(validateTarget('A.EVLS', 'a.evls', taken), { ok: true, name: 'A.EVLS' }); // só a caixa: permitido
  assert.deepEqual(validateTarget('c', 'a.evls', new Set(taken)), { ok: true, name: 'c.evls' }); // c.txt ≠ c.evls
});

test('renameStrategy: move quando existe, senão cópia', () => {
  assert.equal(renameStrategy({ move() {} }), 'move');
  assert.equal(renameStrategy({}), 'copy');
  assert.equal(renameStrategy(null), 'copy');
  assert.equal(renameStrategy({}, 'a.evls', 'A.evls'), 'unsupported'); // só a caixa, sem move
  assert.equal(renameStrategy({ move() {} }, 'a.evls', 'A.evls'), 'move');
  assert.equal(renameStrategy({}, 'a.evls', 'b.evls'), 'copy');
});

test('folderNameOf: só arquivo diretamente na pasta', () => {
  assert.equal(folderNameOf(['a.evls']), 'a.evls');
  assert.equal(folderNameOf(['sub', 'a.evls']), null);
  assert.equal(folderNameOf(null), null);
  assert.equal(folderNameOf([]), null);
});

test('shouldRefresh: limita a uma vez a cada 2 s e não com seletor aberto', () => {
  assert.equal(REFRESH_MIN_MS, 2000);
  assert.equal(shouldRefresh({ hasDir: false, busy: false, now: 5000, last: 0 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: true, now: 5000, last: 0 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 5000, last: 4000 }), false);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 6000, last: 4000 }), true);
  assert.equal(shouldRefresh({ hasDir: true, busy: false, now: 1, last: 0 }), true);
});

test('copyName: "<nome> - cópia.<ext>", numerada se existir, sem sobrescrever e sem empilhar sufixos', () => {
  assert.equal(copyName('a.evls', ['a.evls']), 'a - cópia.evls');
  assert.equal(copyName('a.evls', ['a.evls', 'a - cópia.evls']), 'a - cópia 2.evls');
  assert.equal(copyName('a.evls', ['a.evls', 'a - cópia.evls', 'a - cópia 2.evls']), 'a - cópia 3.evls');
  assert.equal(copyName('a - cópia.evls', ['a.evls', 'a - cópia.evls']), 'a - cópia 2.evls'); // cópia de cópia
  assert.equal(copyName('a - cópia 2.evls', ['a.evls', 'a - cópia 2.evls']), 'a - cópia.evls'); // primeiro número livre
  assert.equal(copyName('A.M', ['a - CÓPIA.m']), 'A - cópia 2.M'); // caixa ignorada na colisão; mantém a extensão
  assert.equal(copyName('a.m', ['a - copy.m'], 'copy'), 'a - copy 2.m');
  assert.equal(copyName('semext', []), 'semext - cópia');
});
test('copyName: respeita 80 caracteres', () => {
  const n = copyName(`${'x'.repeat(76)}.evls`, []);
  assert.equal(n.length, 80);
  assert.ok(n.endsWith(' - cópia.evls'));
  const n2 = copyName(n, [n]);
  assert.ok(n2.length <= 80 && n2.endsWith(' - cópia 2.evls') && n2 !== n);
});
