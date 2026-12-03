// Development-only conversion of pinned MIT source to native ESM.
// Requires Node >=22.13. No npm dependencies, no production build.
import { readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const directory = new URL('../assets/vendor/spice-ts/schematic/', import.meta.url);
const outputs = [];
for (const name of ['symbols', 'symbol-styles', 'layout']) {
  const source = await readFile(new URL(name + '.ts', directory), 'utf8');
  const code = stripTypeScriptTypes(source, { mode: 'strip' });
  outputs.push([name, '// Generated from pinned MIT source; see LICENSE and UPSTREAM.md.\n' + code]);
}
for (const [name, code] of outputs) {
  await writeFile(new URL(name + '.js', directory), code, 'utf8');
}
