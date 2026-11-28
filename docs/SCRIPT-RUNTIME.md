# EEVL Script Studio — Runtime de valores (fase 2)

**Estado: em desenvolvimento.** Este documento descreve o runtime da fase 2 (`assets/js/script/runtime/`): valores, operadores, indexação, formatação da saída, declarações e o registro de funções. Ainda não há tradutor nem execução de scripts: o runtime é chamado diretamente pelos testes, e o JavaScript gerado na fase 3 vai recebê-lo como `rt`. O Script Studio não está disponível no site. As regras de linguagem estão em [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (seções 6.1, 7, 8 e 9.1); em conflito, valem elas.

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `runtime.js` | Ponto de entrada: reexporta tudo abaixo (o objeto `rt` do código gerado) |
| `value.js` | Formas canônicas, `makeMatrix`, `canon`, conversões (`toMatrix`, `fromRows`, `toRows`), `COLON`, limites (`setLimits`) |
| `errors.js` | `ScriptError` com `code` e `params` estáveis; mensagens em pt-BR |
| `ops.js` | Operadores elemento a elemento com broadcasting, comparações, lógicos, transpostas e operações matriciais (`*`, `/`, `\`, `^`) |
| `indexing.js` | `subsref`, `subsasgn` (com crescimento e remoção por `[]`), `endValue`, `colon` (intervalos), `horzcat`/`vertcat` |
| `format.js` | `formatValue` e `formatDisp`: `format short`, `long`, `shortEng`, `longEng`; textos fixos em pt-BR, en e es |
| `decl.js` | `declare`, `checkAssign`, `redeclare`: verificação dinâmica de `int real complex bool char sys`, tamanho fixo e `varsize` |
| `registry.js` | Function Registry com 28 funções escritas à mão (`lookup`, `callFunction`) |

Módulos ESM puros, sem DOM e sem dependências; funcionam no navegador e no Node. As regras detalhadas e as divergências deliberadas do Octave estão no comentário inicial de cada arquivo, para não haver duas cópias que possam divergir.

## Formas canônicas dos valores

| Valor | Representação |
| --- | --- |
| double real escalar | `number` (o caminho rápido do modo rápido depende disso) |
| lógico escalar | `boolean` |
| texto (`char`) | `string`; `''` é 0×0 |
| matriz | `{type: 'matrix', rows, cols, dims: null, re: Float64Array, im: Float64Array \| null, logical}`, column-major |

Todo resultado passa por `canon()`: matriz real 1×1 vira `number`, lógica 1×1 vira `boolean`, complexo 1×1 continua matriz. Complexo nunca volta a real sozinho (questão 4). `dims` vale sempre `null` na v1 e fica reservado para N-D (seção 7). Os argumentos nunca são alterados (semântica de valor).

## Regras principais

- **Real por padrão** (seção 6.1): o tipo do resultado depende só dos tipos dos argumentos. `sqrt`, `log` e `^`/`.^` com resultado que exigiria complexo dão `domainError`, com o índice do primeiro elemento e a sugestão (`complexsqrt(x)`, `complexlog(x)`, `complexpower(a, b)`).
- **Broadcasting** implícito, como no MATLAB R2016b+; dimensões incompatíveis dão `dimMismatch`.
- **Comparações com complexos:** `==` e `~=` usam real e imaginário; `<`, `<=`, `>`, `>=` só a parte real, como o MATLAB (o Octave compara o módulo).
- **Indexação** base 1, com as formas de resultado do MATLAB/Octave; mais de dois subscritos dá `tooManyDims` (seção 7). Crescimento preenche com zeros; crescimento linear de uma matriz dá `linearGrowthMatrix`.
- **Limites** (seção 4): 10⁷ elementos por matriz (`matrixTooLarge`), ajustável por `setLimits`. O limite de memória total, o de linhas do console e o envio ao workspace ficam com o executor (fase 3).
- **Declarações:** violar classe, complexidade ou tamanho fixo dá `declClass` ou `declSize`; inicializar com `[]` torna a variável `varsize`.

## Divergências do Octave que afetam resultados

O Script Studio segue o MATLAB nos pontos abaixo (detalhes nos comentários iniciais dos módulos e em [tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md)):

- `A\b` retangular ou de posto deficiente devolve a solução **básica** (QR com pivotamento, como o MATLAB); o Octave devolve a de norma mínima. Exemplo: `[1 1]\5` dá `[5; 0]`, e não `[2.5; 2.5]`. NaN ou Inf no sistema dá `nonFiniteSystem`.
- `<`, `<=`, `>`, `>=` com complexos comparam a parte real; `&`, `|` e `~` com complexos dão `typeError`.
- `sum([], 1)` dá 1×0, como o MATLAB (o Octave dá 1×1).
- `max`/`min` de lógico ou texto devolvem double; com complexos, comparam módulo e depois ângulo.

## Pendências para a fase 3

- **Semântica de valor:** o runtime nunca altera argumentos e às vezes devolve o próprio argumento (por exemplo, `subsref(A, [])`). Se o caminho rápido escrever direto no `Float64Array` (`A.re[k] = v`, seção 6.1), o executor precisa de cópia na primeira escrita (seção 6.3) para que `B = A; B(1) = 0` não altere `A`.
- **Avisos:** `A\b` de posto deficiente e conversões de texto não têm aviso ainda; o MATLAB avisa nesses casos. O canal de avisos entra com o console.
- **Limites do executor:** memória total estimada, linhas do console e envio ao workspace (seção 4).

## Erros

`ScriptError {code, params, message}`, com os códigos listados em `RUNTIME_MESSAGES_PT` (`errors.js`). Como nos erros de sintaxe ([SCRIPT-GRAMMAR.md](SCRIPT-GRAMMAR.md)), só `code` e `params` são estáveis; a linha do script será acrescentada pelo tradutor.

## Testes

| Arquivo | Cobertura |
| --- | --- |
| `tests/script-runtime-ops.test.mjs` | operadores |
| `tests/script-runtime-indexing.test.mjs` | indexação, intervalos, concatenação |
| `tests/script-runtime-format.test.mjs` | formatação, incluindo todos os exemplos da seção 9.1 |
| `tests/script-runtime-decl.test.mjs` | declarações |
| `tests/script-runtime-registry.test.mjs` | registro de funções |
| `tests/script-runtime-octave.test.mjs` | comparação com referências do GNU Octave ([tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md)) |

As referências do Octave são geradas por `node scripts/build-octave-refs.mjs` (ferramenta de desenvolvimento) e comparadas com tolerância relativa de 10⁻¹², relativa à escala da matriz.
