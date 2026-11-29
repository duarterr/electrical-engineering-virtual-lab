// Gera experiments/script-studio/help-content/outputs.json: a saída (texto do console no modo de depuração, como
// no botão Run) e o erro de cada exemplo da ajuda, produzidos pelo tradutor, pelo condutor e pelo runtime reais.
// Ferramenta de desenvolvimento (Node); o site não depende dela. tests/script-help-content.test.mjs confere que o
// arquivo está atualizado: depois de mudar um exemplo, rode `node scripts/build-help-outputs.mjs`.
import { writeFileSync } from 'node:fs';
import { allExamples } from '../experiments/script-studio/help-content/index.js';
import { runScript } from '../tests/helpers/run-script.mjs';

export async function buildOutputs() {
  const out = {};
  for (const ex of allExamples()) {
    const r = await runScript(ex.code, { mode: 'debug' });
    out[ex.id] = { out: r.text, error: r.error ? { code: r.error.code, message: r.error.message, line: r.error.line } : null };
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = await buildOutputs();
  writeFileSync(new URL('../experiments/script-studio/help-content/outputs.json', import.meta.url), `${JSON.stringify(data, null, 1)}\n`, 'utf8');
  console.log(`${Object.keys(data).length} exemplos gravados`);
}
