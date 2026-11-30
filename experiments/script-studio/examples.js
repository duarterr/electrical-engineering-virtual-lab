// STUB do menu de Exemplos: o agente de conteúdo substitui este arquivo (mesmo contrato); na mesclagem vale o dele.
// Contrato: EXAMPLES (congelado) com { id, file, title, summary, source } por idioma; exampleSource(id, lang) cai para pt-BR.
export const EXAMPLES = Object.freeze([
  Object.freeze({
    id: 'fast-run', file: 'exemplo_fast_run.evls',
    title: { 'pt-BR': 'Fast Run: laço pesado', en: 'Fast Run: heavy loop', es: 'Fast Run: lazo pesado' },
    summary: { 'pt-BR': 'Compare Run e Fast Run num laço escalar.', en: 'Compare Run and Fast Run on a scalar loop.', es: 'Compare Run y Fast Run en un lazo escalar.' },
    source: {
      'pt-BR': '% Exemplo (provisório): rode com Run e depois com Fast Run.\ntic;\ns = 0;\nfor k = 1:100000\n  s = s + sin(k);\nend\ndisp(s)\ntoc\n',
      en: '% Example (placeholder): run with Run, then with Fast Run.\ntic;\ns = 0;\nfor k = 1:100000\n  s = s + sin(k);\nend\ndisp(s)\ntoc\n',
      es: '% Ejemplo (provisional): ejecute con Run y luego con Fast Run.\ntic;\ns = 0;\nfor k = 1:100000\n  s = s + sin(k);\nend\ndisp(s)\ntoc\n',
    },
  }),
  Object.freeze({
    id: 'filter', file: 'exemplo_filtro.evls',
    title: { 'pt-BR': 'Filtro passa-baixas', en: 'Low-pass filter', es: 'Filtro pasa-bajas' },
    summary: { 'pt-BR': 'Seno simples em um gráfico.', en: 'A simple sine plot.', es: 'Un seno simple en un gráfico.' },
    source: {
      'pt-BR': '% Exemplo (provisório): gráfico simples.\nt = 0:0.01:1;\nplot(t, sin(2*pi*5*t))\n',
      en: '% Example (placeholder): simple plot.\nt = 0:0.01:1;\nplot(t, sin(2*pi*5*t))\n',
      es: '% Ejemplo (provisional): gráfico simple.\nt = 0:0.01:1;\nplot(t, sin(2*pi*5*t))\n',
    },
  }),
]);

export function exampleSource(id, lang) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return '';
  return ex.source[lang] ?? ex.source['pt-BR'];
}
