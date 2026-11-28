// Erros de execução do runtime do Script Studio (fase 2).
// Mesmo formato dos erros de sintaxe (../errors.js): `code` e `params` são estáveis e independentes
// de idioma; `message` é gerada aqui em pt-BR (docs/I18N.md prevê en e es depois). A linha do script
// é acrescentada pelo tradutor (fase 3) em `loc`; o runtime não conhece posições.

const q = (s) => `'${s}'`;
const dims = (r, c) => `${r}×${c}`;

export const RUNTIME_MESSAGES_PT = {
  // Operações
  dimMismatch: (p) => `Dimensões incompatíveis em ${q(p.op)}: ${dims(p.r1, p.c1)} e ${dims(p.r2, p.c2)}.`,
  innerDimMismatch: (p) => `Dimensões internas incompatíveis em ${q(p.op)}: ${dims(p.r1, p.c1)} e ${dims(p.r2, p.c2)}. Para multiplicar elemento a elemento, use '.*'.`,
  notSquare: (p) => `${q(p.op)} exige matriz quadrada (recebido ${dims(p.r, p.c)}).`,
  matrixPowerExponent: () => "Na potência de matriz 'A^p', p deve ser escalar inteiro. Para potência elemento a elemento, use '.^'.",
  domainError: (p) => `${p.what}${p.index ? ` (elemento ${p.index}: ${p.value})` : ''}; o resultado seria complexo. Use ${p.suggestion}.`,
  singularMatrix: () => 'Matriz singular ou mal condicionada: o sistema não tem solução única.',
  nonFiniteSystem: () => "O sistema A\\b tem NaN ou Inf; a solução não é definida.",
  typeError: (p) => `Operação ${q(p.op)} não é definida para ${p.type}.`,
  logicalNaN: () => 'NaN não pode ser convertido para lógico.',
  // Indexação
  badIndex: (p) => `Índice inválido ${p.value}: os índices devem ser inteiros positivos ou lógicos.`,
  indexOutOfBounds: (p) => (p.dim === 0
    ? `Índice ${p.index} fora dos limites: o arranjo tem ${p.size} elemento(s).`
    : `Índice ${p.index} fora dos limites na dimensão ${p.dim}: o tamanho é ${p.size}.`),
  logicalIndexTooLong: (p) => `Índice lógico com ${p.length} elementos para um arranjo de ${p.size} elementos.`,
  tooManyDims: () => 'Arranjos com mais de 2 dimensões ainda não são suportados.',
  assignCountMismatch: (p) => `A atribuição tem ${p.left} elemento(s) à esquerda e ${p.right} à direita.`,
  deleteShape: () => 'Para remover elementos com [], use um único índice ou ":" em todas as dimensões menos uma.',
  linearGrowthMatrix: () => 'Não é possível aumentar uma matriz com índice linear; use dois índices (A(i,j)).',
  // Concatenação e intervalos
  concatMismatch: (p) => (p.dir === 'h'
    ? `Concatenação horizontal com número de linhas diferente (${p.a} e ${p.b}).`
    : `Concatenação vertical com número de colunas diferente (${p.a} e ${p.b}).`),
  charRows: () => 'Matrizes de texto com várias linhas estão fora desta versão; use um texto por variável.',
  rangeStep: () => 'O passo de um intervalo a:p:b não pode ser NaN.',
  rangeTooLong: (p) => `O intervalo teria ${p.n} elementos, acima do limite de ${p.limit}.`,
  scalarRequired: (p) => `${q(p.what)} deve ser um escalar real.`,
  // Limites (seção 4)
  matrixTooLarge: (p) => `A matriz teria ${p.n} elementos (${p.mb} MB), acima do limite de ${p.limit} elementos.`,
  // Declarações (seção 6.1)
  declClass: (p) => `${q(p.name)} foi declarada ${p.decl}, mas recebeu ${p.got}.`,
  declSize: (p) => `${q(p.name)} tem tamanho fixo ${dims(p.r, p.c)}, mas recebeu ${dims(p.r2, p.c2)}. Para permitir outro tamanho, declare com varsize.`,
  declRedeclared: (p) => `${q(p.name)} já foi declarada como ${p.old}; não pode ser declarada de novo como ${p.decl}.`,
  // Funções
  undefinedFunction: (p) => `Função ou variável ${q(p.name)} não definida.`,
  tooManyInputs: (p) => `${q(p.name)} aceita no máximo ${p.max} argumento(s) de entrada.`,
  tooFewInputs: (p) => `${q(p.name)} exige pelo menos ${p.min} argumento(s) de entrada.`,
  tooManyOutputs: (p) => `${q(p.name)} devolve no máximo ${p.max} valor(es).`,
  badArgument: (p) => `${q(p.name)}: ${p.detail}`,
  // ---- fn-env ----
  ticNotCalled: () => "Chame 'tic' antes de 'toc'.",
  // ---- fim fn-env ----
  // ---- fn-text ----
  userError: (p) => p.message,
  // ---- fim fn-text ----
  // ---- fn-linalg ----
  nonFiniteMatrix: (p) => `${q(p.op)}: a matriz não pode conter NaN ou Inf.`,
  notPositiveDefinite: () => 'A matriz deve ser definida positiva.',
  // ---- fim fn-linalg ----
};

export function formatRuntimeMessage(code, params = {}) {
  const fn = RUNTIME_MESSAGES_PT[code];
  return fn ? fn(params) : `Erro de execução (${code}).`;
}

/** Erro de execução do script: `code`, `params` estáveis; `message` em pt-BR. */
export class ScriptError extends Error {
  constructor(code, params = {}) {
    super(formatRuntimeMessage(code, params));
    this.name = 'ScriptError';
    this.code = code;
    this.params = params;
  }
}

export const fail = (code, params) => { throw new ScriptError(code, params); };
