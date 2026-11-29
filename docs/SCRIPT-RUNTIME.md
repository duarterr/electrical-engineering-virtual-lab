# EEVL Script Studio — Runtime de valores (fase 2)

**Estado: em desenvolvimento.** Este documento descreve o runtime da fase 2 (`assets/js/script/runtime/`): valores, operadores, indexação, formatação da saída, declarações e o registro de funções. Ainda não há tradutor nem execução de scripts: o runtime é chamado diretamente pelos testes, e o JavaScript gerado na fase 3 vai recebê-lo como `rt`. O Script Studio não está disponível no site. **Fase 6 (registry e core completos): em andamento**, com as funções novas descritas em "Funções da fase 6" abaixo; a validação contra o Octave ainda não foi feita (ver Pendências). As regras de linguagem estão em [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (seções 6.1, 7, 8 e 9.1); em conflito, valem elas.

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
| `registry.js` | Function Registry (`lookup`, `callFunction`, `names`): junta as entradas próprias (construção, `sqrt`, `log`, `sin`, reduções, `max`/`min`) com as dos módulos `fn-*.js` e rejeita nomes repetidos |
| `fnlib.js` | Utilitários dos módulos de funções: conversão de argumentos, `unary` (elemento a elemento), `zip` (broadcasting de dois argumentos), núcleos complexos, `entry` (formato das entradas) |
| `fn-elementary.js` | Trigonométricas, hiperbólicas, `log10`, `log2`, `floor`/`ceil`/`fix`/`sign`, `rem`, `hypot`, `nthroot` e as variantes `complexasin`, `complexacos`, `complexacosh`, `complexatanh`, `complexlog10`, `complexlog2` |
| `fn-arrays.js` | `horzcat`/`vertcat`/`cat`, `fliplr`, `flipud`, `circshift`, `tril`, `triu`, `find`, `any`, `all`, `nnz`, `sort`, `unique`, `cumsum`, `cumprod`, `dot`, `cross` |
| `fn-env.js` | Testes (`isequal`, `isnan`, `isreal`, `ismember`, `isscalar`...), `xor`, constantes (`pi`, `Inf`, `NaN`, `eps`, `i`/`j`, `true`/`false`, `intmax`...), `rand`, `randn`, `randi`, `rng`, `tic`, `toc` |
| `fn-text.js` | `sprintf`, `fprintf`, `num2str`, `mat2str`, `str2double`, `strcmp` e variantes, `strcat`, `upper`, `lower`, `strtrim`, `strrep`, `error`, `warning`, `assert`; exporta `sprintfCore` para o executor |
| `fn-linalg.js` | Álgebra linear sobre o core: `det`, `inv`, `pinv`, `rank`, `trace`, `norm`, `cond`, `lu`, `qr`, `chol`, `svd`, `eig`, `expm`, `logm`, `sqrtm`, `null`, `orth`, `kron`, `diag`, `reshape` |
| `fn-signal.js` | Polinômios (`roots`, `poly`, `polyval`, `polyfit`, `polyder`, `polyint`, `conv`, `deconv`, `residue`), sinais (`fft`, `ifft`, `fftshift`, `ifftshift`, `filter`, `unwrap`, `xcorr`, `freqz`, `hamming`, `hann`, `blackman`) e estatística/numérico (`std`, `var`, `median`, `mode`, `trapz`, `cumtrapz`, `diff`, `interp1`, `logspace`, `meshgrid`) |
| `sys.js` | Tipo sistema (seção 7.2): `{type: 'sys', kind: 'tf' \| 'zpk' \| 'ss', Ts, nin, nout, core}`, imutável; conversões, interconexão e os operadores com sistemas, chamados por `ops.js` (`G*H`, `G+H`, `G-H`, `G/H`, `k*G`, `G^n`); propriedades (`sysProperty`: `num`, `den`, `A`...) |
| `fn-control.js` | Construtores e dados (`tf`, `zpk`, `ss`, `tf('s')`, `tfdata`...), `series`, `parallel`, `feedback`, `minreal`, análise (`pole`, `zero`, `damp`, `dcgain`, `bode`, `margin`, `freqresp`, `isstable`...), dados de gráficos (`nyquist`, `nichols`, `pzmap`, `rlocus`), respostas no tempo (`step`, `impulse`, `lsim`, `initial`, `stepinfo`), `c2d`/`d2c` e projeto (`ctrb`, `obsv`, `place`, `acker`, `lyap`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe`) |
| `fn-session.js` | Funções de sessão: `disp`, `print`, `clc`, `clear`, `format`, `who` (usam os ganchos da sessão e `writeOutput`; `maxOut: 0`) e as puras `class` e `π` |
| `fn-handles.js` | Funções que recebem função (handle): `ode45`, `ode23`, `fzero`, `integral`, `fminsearch`, `fminbnd` |
| `io.js` | Canais de saída (`fprintf`) e de avisos (`warning`): o executor instala os destinos com `setOutputSink`/`setWarningSink`; sem destino, o texto fica num buffer (`takeOutput`, `takeWarnings`). Também guarda o gancho da sessão (`setSession`/`getSession`, abaixo) |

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
- As funções dos módulos `fn-*.js` listam as próprias divergências no comentário inicial de cada módulo. As principais: `asin(2)` e afins com argumento real dão `domainError` (use `complexasin` etc.), e nos cortes de ramo `complexasin(2)` segue o MATLAB (`1.5708 - 1.3170i`, conjugado do C99); `sprintf('%.0f', 2.5)` dá `3` (metade se afasta de zero); `sprintf` usa só a parte real de complexos; `num2str` de matriz com mais de uma linha dá `charRows`.

## Integração com o executor (fase 3)

O tradutor e o executor da fase 3 ([SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md)) cumprem as regras que o runtime deixa para eles:

- **Chamadas como instrução:** o código gerado usa `rt.callStmt` (translate/support.js). `toc` sem saída escreve `Elapsed time is X seconds.` por `writeOutput`; os valores de `tic`, `rng`, `fprintf`, `warning`, `error` e `assert` são descartados; funções com `maxOut: 0` não criam `ans`. Pedir valor de uma função sem saída (`x = disp(1)`) dá `noOutput`.
- **Estado por execução:** o condutor instala `setOutputSink`, `setWarningSink` (prefixo traduzido), `setSession` e chama `resetWarningState()` no início de cada execução. O gerador aleatório começa com semente 0 ao carregar o módulo (`resetRandom`), como antes.
- **`error`/`assert`:** a mensagem mostrada é exatamente o texto do usuário (`userError`).
- **Sistemas:** `G.num`, `G.A` etc. passam por `sysProperty` (`rt.getField`).
- **Handles:** valores de função têm `call` (gerador) e `callSync`; `ode45`, `ode23`, `fzero`, `integral`, `fminsearch` e `fminbnd` usam `callSync`.
- **Semântica de valor:** no modo de depuração toda atribuição indexada passa por `subsasgn`, que devolve um valor novo, então `B = A; B(1) = 0` nunca altera `A`. A cópia na primeira escrita continua pendente para o **modo rápido** (fase 4), se ele escrever direto no `Float64Array`.

### Pendências

- **Fase 6, validação contra o Octave:** as funções P2 (`unique`, `xcorr`, `freqz`, `fminbnd`, `nyquist`, `nichols`, `pzmap`, `rlocus` e as já existentes: `ode45`, `ode23`, `fzero`, `fminsearch`, `meshgrid`, `kron`, `fftshift`, janelas, `conv 'same'`, `norm`, `null`, `orth`, `sqrtm`, `lu`, `qr`, `chol`) têm casos `p2-*` em `tests/script-studio/octave/cases.mjs`, mas **ainda sem referência**: o Octave não estava disponível. Enquanto não se rodar `node scripts/build-octave-refs.mjs` (comando para Windows no README da pasta) os testes são `todo`; `xcorr`, `hann` (pacote `signal`) e `nyquist`, `nichols`, `pzmap`, `rlocus` (pacote `control`) exigem o pacote do Octave Forge. Não declarar a fase concluída antes disso. Pontos a conferir: orientação de `r` em `xcorr`, `ia`/`ic` em `unique` (padrão do Octave), formato de `rlocus` e convenções de `nichols`.
- **Consistência de gráficos:** estender `plotsWithoutOutput` a `bode`, `step`, `impulse`, `margin`, `lsim` e `initial` mudaria o comportamento atual (hoje devolvem dados como instrução); decidir com a fase 7.
- **Avisos:** `A\b` de posto deficiente e conversões de texto ainda não avisam (o MATLAB avisa).
- **Limites do executor:** o console guarda 10 000 linhas e o envio ao workspace tem teto de 10⁶ elementos; falta a estimativa de memória total (seção 4).
- **Números aleatórios:** gerador mulberry32 (core), não o Mersenne Twister do MATLAB; as sequências são reprodutíveis com `rng(s)`, mas diferentes das do MATLAB.
- **Gráficos:** `bode`, `step` e afins devolvem só colunas numéricas (e `nyquist`, `nichols`, `pzmap`, `rlocus` e `freqz` só dados: sem saída pedida dão `graphicsNotAvailable`; `bode`, `step`, `impulse`, `margin`... ainda não, decisão a tomar na fase 7); o desenho fica com a fase 7. `stepinfo` devolve uma linha `[RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]` enquanto não houver struct.

### Achados do teste de tipos (fase 3): corrigidos

O teste sistemático do requisito 2 (`tests/script-runtime-types.test.mjs`, [tests/script-studio/types/README.md](../tests/script-studio/types/README.md)) apontou os itens abaixo; as correções têm regressões em `tests/script-runtime-fixes.test.mjs`. `KNOWN_METADATA_MISMATCHES` e `KNOWN_CRASHES` ficaram vazias; `KNOWN_VIOLATIONS` guarda só os casos aceitos.

- **Laço infinito no core (corrigido):** `expm` de matriz com norma 1 acima de ~9e307 não terminava (`s = ceil(log2(nrm / 0.5)) + 1` virava Infinity, e `lsim` herdava via `expm(A·dt)`). `core/matrix.js` agora calcula o expoente sem transbordar (resultado Inf/NaN, como o MATLAB/Octave) e entrada não finita é rejeitada com `RangeError`; o teste de tipos mantém `FORMER_HANGS` como regressão e `expm`/`lsim` recebem valores grandes na varredura. O `svd` do core também foi corrigido (U e V ortonormais em matriz de posto deficiente, ver [API.md](API.md)); o adaptador `svdColumns` de `fn-linalg.js` continua refazendo as colunas de ruído (agora redundante, mas inofensivo).

**Violações do requisito 2**

- **Corrigido:** `str2double` devolvia real ou complexo conforme o texto. Agora devolve **sempre real** (`retClass: 'alwaysReal'`); texto que é um número complexo válido (`'1+2i'`, `'3i'`) dá `badArgument` com a sugestão de converter as partes e usar `complex(a, b)`. Texto que não é número continua dando `NaN`, como o MATLAB (ver "Decisões para o autor").
- **Corrigido:** `cat(dim, ...)` com `dim ≥ 3` devolvia o operando não vazio sem converter classe e complexidade; agora aplica a mesma promoção de `dim` 1 e 2 (`cat(3, true, complex([]))` é complexo, como `cat(2, ...)`).
- **Aceitos (inerentes, o MATLAB também depende dos valores):** a forma de `strcat`/`strtrim` (comprimento do texto é um valor: `strtrim(' ')` é vazio), de `null` e `orth` (dimensão do espaço nulo/posto), de `roots` (grau após descartar zeros; a classe e a complexidade são fixas) e de `polyder`, `diff`, `deconv`, `residue` (comprimento do resultado = comprimento do argumento menos algo). O catálogo de tipos só tem "linha", então 1×2 e 1×3 contam como o mesmo tipo e a inferência não vê a diferença; classe e complexidade nunca mudam. Continuam em `KNOWN_VIOLATIONS`, com a justificativa em cada entrada.
- **Reclassificado:** `trapz(A, s)` com `s` escalar lê `s` como **dimensão** (como o MATLAB e o Octave, que só tratam `y` escalar como dado quando `x` também é escalar), então a forma segue o valor de `dim`, exatamente como `sum(A, dim)`; o teste passou a tratar essa variante como `shapeFree`, como as demais funções com `dim`. `trapz(x, y)` com `y` não escalar continua verificada por inteiro.

**Metadados**

- **Corrigido:** vazio complexo (`complex([])`) perdia a complexidade em `horzcat`, `vertcat`, `cat`, `dot`, `det`, `inv`, `expm`, `logm`, `sqrtm`, `diag`, `poly`, `polyder`, `polyint` e `trapz` (`det(complex([]))` é `1+0i`; `poly(complex([]))` e `dot([], complex([]))` também). Argumentos auxiliares que eram ignorados quando vazios (`cutoff`/`dim` de `unwrap`, `n`/`dim` de `diff`, `w` de `std`/`var`, `S` de `polyval`) agora dão `badArgument` se forem complexos, mesmo vazios (nada de complexidade ignorada em silêncio).
- **Novo:** `retKind: 'promoted'` (`horzcat`, `vertcat`, `cat`): classe por promoção sobre todos os operandos (char > double > logical), double sem operandos. Antes o registro dizia `sameAsInput`, o que era falso (`[true, 1]` é double).
- **Novo:** campo opcional `outputs` na entrada do registro (documentado no cabeçalho de `registry.js`): metadados por saída. Usado em `find` (3ª saída com classe e complexidade de X), `std`/`var` (média complexa para entrada complexa), `zpkdata`, `damp`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe`. `retClass` de `damp`, `care`, `dare`, `lqr`, `dlqr`, `lqe`, `dlqe` passou de `alwaysComplex` para `alwaysReal` (descreve a saída principal; os autovalores são a saída com `outputs` próprio).

**Exceções do JavaScript → `ScriptError`**

- `lsim` de ganho estático com `u` escalar e `t` vetor: `badArgument` (u deve ter uma linha por instante de `t`).
- `step`/`impulse`/`initial` discretos com tempo final enorme: o número de amostras é conferido contra `limits.maxElements` antes de alocar (`matrixTooLarge`).
- `repmat`, `diag`, `kron`, operadores e demais alocadores complexos: a parte imaginária é alocada por `makeMatrix(..., true)` depois da checagem de tamanho (`matrixTooLarge` em vez de `RangeError`).
- `cond`, `poly`, `polyder` com valores perto do limite do double: os `TypeError`/`RangeError` do core viram `badArgument` no adaptador (`guardCore` em `fnlib.js`; o core não mudou).


### Decisões para o autor

- **`str2double` de texto complexo:** a opção adotada é "real; texto complexo dá erro" (requisito 2 e a regra "real por padrão, exceção explícita"). A alternativa "sempre complexo" faria `str2double('3.5')` ser complexo, contra o requisito 3. O MATLAB devolve complexo para `'1+2i'`; aqui o erro manda usar `complex(a, b)` com as partes lidas em separado. Confirmar.
- **`str2double` de texto inválido continua `NaN`** (como o MATLAB), apesar do requisito 6: é a convenção documentada da função (sinaliza falha de leitura). Confirmar, ou trocar por erro.
- **Complexo vazio como argumento auxiliar** (`unwrap(x, complex([]))`, `std(x, complex([]))`...): erro, em vez de ser ignorado como o `[]` real.
- **`retClass` por saída** e **`retKind: 'promoted'`**: extensão do formato do registro; o tradutor ainda não lê esses campos.

## Sessão e funções de sessão (`io.js`, `fn-session.js`)

`setSession(hooks | null)` e `getSession()` (reexportadas por `runtime.js`). Os ganchos: `format()` (formato atual: `'short' | 'long' | 'shortEng' | 'longEng'`), `setFormat(f)`, `lang()` (`'pt-BR' | 'en' | 'es'`), `clc()`, `clearVars(nomes | null)` (`null` apaga tudo) e `variableNames()`.

| Função | Comportamento |
| --- | --- |
| `disp(a, b, ...)`, `print(...)` | Formatam cada argumento como `formatDisp` (formato e idioma da sessão). Escalares, textos e vazios não 0×0 ficam na mesma linha separados por um espaço; matrizes começam em linha nova; argumento que formata como vazio é ignorado; sempre termina com `\n`. Ex.: `print("a", 5, "b")` → `a 5 b`; `print("M:", [1 2])` → `M:` e a matriz na linha seguinte. Extensão: no MATLAB `disp` aceita um só argumento e `print` exporta figuras |
| `clc()` | Chama `clc()` da sessão |
| `clear()`, `clear("all")`, `clear("x", "y")` | Apaga tudo ou só as variáveis nomeadas (`clearVars`) |
| `format("long")` | `short`, `long`, `shortEng`, `longEng` (sem diferenciar maiúsculas); `format()` volta a `short`; `compact`/`loose` são aceitos e ignorados; outro nome dá `badFormat` |
| `who()` | Escreve os nomes ordenados (título traduzido + nomes separados por dois espaços) |
| `class(x)` | `"double"`, `"logical"`, `"char"`, `"function_handle"` ou `"tf"`/`"zpk"`/`"ss"`. Pura |
| `π` | Constante, igual a `pi` (`π(m,n)` dá matriz). Pura; o parser proíbe atribuir a ela |

Erros novos: `noEnvironment`, `badFormat`, `noOutput` (este é lançado pelo executor, `x = disp(1)`) e `graphicsNotAvailable` (fase 6, ver abaixo). `logical(x)` e `complex(a, b)` ficam em `fn-env.js` (acrescentadas na fase 3; `complex` devolve sempre complexo).

## Funções com handle (`fn-handles.js`)

Recebem um valor função `{ type: 'function', callSync(args, nargout) → saídas }` e usam `callSync(args, 1)[0]`. Erros da função do usuário (`ScriptError`) atravessam sem alteração; erros dos algoritmos do core viram `badArgument` com a mensagem original. Metadados: `pure: false` (chamam código do usuário, que pode ter efeitos como `disp`; o executor não deve avaliá-las em tempo de compilação), `retClass: 'alwaysReal'`, `onComplex: 'n/a'`. Sem structs na v1, as opções vão como **pares nome/valor** no fim (sem diferenciar maiúsculas); nome desconhecido dá `badArgument`.

| Assinatura | Notas |
| --- | --- |
| `[t, y] = ode45(f, tspan, y0, ...)`, `ode23` | `f(t, y)` recebe `t` escalar e `y` coluna (escalar com 1 componente) e devolve coluna ou linha. `t` sai coluna e `y` com uma linha por instante. Opções: `"RelTol"`, `"AbsTol"` (escalar ou vetor), `"InitialStep"`, `"MaxStep"`, `"Refine"`. Com uma saída devolve `t` (o MATLAB devolve `sol`). O número de pontos de saída com `tspan` de 2 elementos difere um pouco do Octave (105 contra 101 com `RelTol` 1e-8); com ≥ 3 instantes sai exatamente neles |
| `[x, fval, exitflag] = fzero(f, x0, ...)` | `x0` escalar (busca de intervalo) ou `[a b]`. Opções: `"TolX"`, `"MaxIter"`, `"MaxFunEvals"`. `exitflag`: 1 raiz, 0 limite, -5 provável polo (o Octave devolve sempre 1). Sem 4ª saída |
| `[q, errbnd] = integral(f, a, b, ...)` | Simpson adaptativo do core (não Gauss–Kronrod); `RelTol` 1e-8 e `AbsTol` 1e-10 por padrão (MATLAB: 1e-6). **`f` é chamada com escalares**, um ponto por vez (não precisa ser vetorizada). `a`/`b` podem ser `±Inf` (mudança de variável; supõe que `f` decai). Singularidade no extremo dá erro. Não convergir emite aviso `EEVL:integral:tolerance`. Opções: `"AbsTol"`, `"RelTol"` |
| `[x, fval, exitflag] = fminbnd(f, x1, x2, ...)` | Mínimo local em `[x1, x2]` pelo método de Brent do core (`core/solvers.js`: seção áurea e parábola, como o `fminbnd.m` do MATLAB); `f` é chamada com escalares reais, nunca nos extremos. Opções: `"TolX"` (padrão **1e-4**, como o MATLAB; o Octave usa outro padrão, por isso as referências fixam `TolX`), `"MaxIter"` e `"MaxFunEvals"` (500). `exitflag` 1 ou 0. Mínimo na fronteira dá `x` a ≈ `TolX` dela; `x1 > x2` é `badArgument`. Sem a 4ª saída `output` |
| `[x, fval, exitflag] = fminsearch(f, x0, ...)` | Nelder–Mead do `fminsearch.m` do MATLAB (o core só tem BFGS, então o simplex está no módulo): simplex inicial com +5%, `TolX` = `TolFun` = 1e-4, `MaxIter` = `MaxFunEvals` = 200·n. `f` recebe `x` no formato de `x0`. O Octave usa outro algoritmo; os resultados coincidem só até a tolerância |

Exemplos (pt-BR):

```
[t, y] = ode45(@(t, y) -2*y, [0 1], 1);                 % y(end) ≈ 0,1353
[x, fval] = fzero(@(x) cos(x) - x, 0.5);                % x = 0,7391
q = integral(@(x) exp(-x.^2), -Inf, Inf);               % √π
[x, fval] = fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0]);
[x, fval] = fminbnd(@(x) (x-2).^2, 0, 5);               % x = 2 (erro < TolX = 1e-4)
```

## Funções da fase 6 (registro completo)

Resumo do que a fase 6 acrescentou ao registro, com a semântica adotada (o comentário inicial de cada módulo tem a lista completa de divergências). Todas aceitam apenas as formas listadas; as demais dão `badArgument`. Fórmulas e métodos do core estão em [API.md](API.md).

| Função | Chamada | Semântica e limitações |
| --- | --- | --- |
| `unique` (`fn-arrays.js`) | `[C, ia, ic] = unique(A[, 'first' \| 'last' \| 'stable' \| 'sorted'])` | `C = A(ia)` e `A(:) = C(ic)`; ordem crescente (`'stable'`: da primeira ocorrência). `ia`, `ic` sempre colunas; `C` linha só para vetor linha, senão coluna. Cada NaN é distinto e vai para o fim; `-0 = 0`; complexos por módulo e ângulo (como `sort`); texto e lógico mantêm a classe. Vazios: `0×0 → 0×0`, `1×0 → 1×0`, os outros `0×1`. **Sem** `'rows'`, `'legacy'` nem `uniquetol` |
| `xcorr` (`fn-signal.js`) | `[r, lags] = xcorr(x[, y][, maxlag][, modo])` | `r(m) = Σ x(n+m)·conj(y(n))` (core `xcorr`). Segundo argumento escalar é `maxlag`, vetor é `y`; `maxlag` padrão `N−1`; modos `'none'` (padrão), `'biased'`, `'unbiased'`, `'coeff'`. `r` é linha só se as entradas são linhas; `lags` é sempre linha. Só vetores (sem multicanal); complexo suportado |
| `freqz` (`fn-signal.js`) | `[h, w] = freqz(b[, a[, n \| w]])` | `n` pontos em `[0, π)` (padrão 512, sem π) ou vetor `w` (≥ 2 elementos, rad/amostra); `h` complexo e `w` real, ambos colunas. `a` não é normalizada. Sem `'whole'`, `fs` nem SOS |
| `nyquist` | `[re, im, w] = nyquist(G[, w])` | `G(jω)` (ou `G(e^{jωTs})`) em ω > 0, colunas `N×1`; `w` padrão é o de `bode` |
| `nichols` | `[mag, phase, w] = nichols(G[, w])` | Mesmos dados de `bode`: módulo absoluto e fase em graus desembrulhada |
| `pzmap` | `[p, z] = pzmap(G)` | Polos e zeros (colunas complexas), SISO |
| `rlocus` | `[r, k] = rlocus(G[, k])` | Raízes de `den + K·num`: `r(:, j)` com o ganho `k(j)` (uma linha por ramo), `k` linha. Sem `k`: `k = 0` e 100 ganhos em escala logarítmica ao redor de `kref = ρ^(n-m)·\|d0/n0\|` (não é a grade adaptativa do MATLAB); a ordem dos ramos segue a continuidade (pode diferir do MATLAB). Sistema impróprio e ganho que anula o termo líder dão `badArgument` |

**Forma dos dados de gráficos.** O MATLAB devolve `re`, `im`, `mag` e `phase` de sistemas SISO como arrays `1×1×N`. O runtime só tem matrizes 2-D (`dims` reservado na v1), então saem colunas `N×1`, como `bode` e `freqresp` já faziam; o equivalente do MATLAB é `squeeze(re)`. Unidades: frequências em rad/s (rad/amostra em `freqz`), módulo absoluto (não dB), fase em graus (`nichols`).

**Chamada sem saída.** `freqz`, `nyquist`, `nichols`, `pzmap` e `rlocus` desenham um gráfico no MATLAB quando chamadas sem argumentos de saída. O registro marca essas entradas com `plotsWithoutOutput` (exemplo de chamada com saída, ver o cabeçalho de `registry.js`); como **instrução** (`nyquist(G)`, `rt.callStmt`) dão o erro `graphicsNotAvailable`, que diz que os gráficos chegam na fase 7 e mostra a chamada correta. Com atribuição (`x = nyquist(G)`, `[re, im] = nyquist(G)`) calculam normalmente. `bode`, `step`, `impulse`, `margin` etc., anteriores a esta regra, continuam devolvendo os dados sem gráfico também como instrução; unificar é decisão pendente (ver "Pendências").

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
| `tests/script-runtime-fn-elementary.test.mjs`, `-fn-arrays`, `-fn-env`, `-fn-text` | funções dos módulos `fn-*.js` |
| `tests/script-runtime-fn-linalg.test.mjs`, `-fn-signal`, `-fn-control`, `tests/script-runtime-sys.test.mjs` | adaptadores do core e tipo sistema |
| `tests/script-runtime-session.test.mjs`, `tests/script-runtime-handles.test.mjs` | ganchos da sessão e funções de sessão; funções com handle (referências do Octave 8.4, tolerâncias nos comentários dos testes) |
| `tests/script-runtime-types.test.mjs`, `tests/script-runtime-fixes.test.mjs` | invariância do tipo do resultado em relação aos valores (requisito 2) e regressões das correções dela |
| `tests/script-runtime-numpy.test.mjs` | comparação independente das funções numéricas dos módulos `fn-*.js` com referências de mpmath (30 dígitos) e numpy (`tests/script-studio/numpy/refs.json`) |
| `tests/script-runtime-octave.test.mjs` | comparação com referências do GNU Octave ([tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md)); os casos P2 da fase 6 ficam `todo` até as referências serem geradas |
| `tests/core-fminbnd.test.mjs`, `tests/core-signal-xcorr-freqz.test.mjs` | `fminbnd`, `xcorr` e `freqz` no core |

As referências de mpmath/numpy são geradas por `python3 scripts/build-numpy-refs.py` (ferramenta de desenvolvimento; exige numpy e mpmath), que cobre as funções novas enquanto não há Octave disponível para elas. As referências do Octave são geradas por `node scripts/build-octave-refs.mjs` (ferramenta de desenvolvimento) e comparadas com tolerância relativa de 10⁻¹², relativa à escala da matriz.
