# Referências do Octave para o runtime do Script Studio

Seção 10 de [SCRIPT-STUDIO.md](../../../docs/SCRIPT-STUDIO.md): os resultados do runtime são comparados com
valores calculados offline pelo GNU Octave, para pegar erros que os dois modos de execução compartilhariam.

| Arquivo | Conteúdo |
| --- | --- |
| `cases.mjs` | Casos: `{id, setup?, octave, run, tol?}`. `setup` são instruções executadas antes; `octave` é a expressão avaliada no Octave; `run(rt)` calcula o mesmo valor com o runtime |
| `runtime.expected.json` | Valores do Octave, gerados pelo script abaixo e versionados |
| `../../script-runtime-octave.test.mjs` | Compara `run(rt)` com o JSON (tolerância relativa padrão 10⁻¹², relativa à escala da matriz) |
| `../../../scripts/build-octave-refs.mjs` | Gera o JSON chamando `octave-cli` (ferramenta de desenvolvimento; o site não depende do Octave) |

Para regenerar depois de mudar `cases.mjs`: `node scripts/build-octave-refs.mjs` (exige `octave-cli` no PATH).
O JSON registra a versão do Octave usada.

Divergências deliberadas do Octave não entram aqui como referência (por exemplo, `sqrt(-4)` é erro no Script Studio,
seção 6.1). Um resultado complexo cuja parte imaginária é zero continua complexo no Script Studio (questão 4) e é
aceito quando o Octave o devolve como real.

Outras divergências conhecidas do Octave, em que o Script Studio segue o MATLAB:

- `<`, `<=`, `>`, `>=` com complexos comparam só a parte real (MATLAB); o Octave compara o módulo e depois o ângulo.
- `A\b` retangular ou de posto deficiente: solução básica (MATLAB); o Octave dá a de norma mínima.
- `sum([], 1)`, `prod([], 1)`, `mean([], 1)`: 1×0 (MATLAB); o Octave dá 1×1.
- Remoção linear numa matriz (`A([1 2]) = []`): vetor linha (MATLAB); o Octave dá coluna.
