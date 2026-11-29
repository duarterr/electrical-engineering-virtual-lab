# EEVL Script Studio — Tradutor e execução (fase 3)

**Estado: em desenvolvimento.** Este documento descreve o tradutor do modo de depuração (*Run*), o condutor, o Worker de sessão e o host da fase 3, e a página experimental que os usa. O modo rápido (*Fast Run*) é a fase 4; o desempenho do modo rápido (fase 5) está parcialmente implementado, ver "Desempenho (fase 5)". O Script Studio não está no catálogo nem no site; a página fica em `experiments/script-studio/`. As regras da linguagem estão em [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (seções 3, 4, 5, 6, 6.1, 8 e 9), a gramática em [SCRIPT-GRAMMAR.md](SCRIPT-GRAMMAR.md) e o runtime em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md).

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `assets/js/script/translate/translate.js` | `translate(fonte, {mode: 'debug', knownVariables, name, validate})` → `{ok, code, errors, sections, functions}`; erros de sintaxe e de compilação são devolvidos, nunca lançados |
| `assets/js/script/translate/resolve.js` | Resolução estática de nomes (variável, função local, registro), escopos, `end`, erros de compilação |
| `assets/js/script/translate/codegen-debug.js` | Gera o módulo do modo de depuração |
| `assets/js/script/translate/support.js` | Auxiliares do código gerado (`rt.atLine`, `rt.forValues`, `rt.indexOrCall`, funções anônimas, `switch`, verificação de chamadas e do bloco `arguments`) |
| `assets/js/script/translate/codegen-fast.js`, `types.js` | Gerador do modo rápido (subclasse do da depuração) e análise de tipos `num`/`bool`/`rd`/`unknown` (fase 5) |
| `assets/js/script/translate/validate.js` | Validador de segurança do JavaScript emitido (seção 10) |
| `assets/js/script/exec/conductor.js` | Condutor: consome o gerador, linha atual, pausa/passo, lotes de saída, objeto `io`, erros |
| `assets/js/script/exec/runtime-worker.js` | Worker de sessão: traduz, carrega o módulo emitido por Blob URL, neutraliza capacidades, mantém o workspace |
| `assets/js/script/exec/host.js` | API da página: `createSession` |
| `experiments/script-studio/` | Página experimental: editor CodeMirror 6, Command Window, workspace, botão `α` |

## Código gerado (modo de depuração)

O tradutor transforma a AST no **texto** de um módulo ES:

```js
//# sourceURL=eevl-script.js
export function* main(rt, env, io) { ... }               // corpo do script
function* uf_<nome>(rt, io, nargout, args) { ... }        // uma por função local; devolve um array de saídas
```

- `rt` é `{...runtime, ...support}`, congelado pelo Worker. O código só referencia `rt`, `env`, `io`, `main`, `args`, `nargout`, nomes `uf_*`, temporários `t<n>` e locais `v_*` (nomes convertidos para ASCII: letras, dígitos e `_` ficam; outros caracteres viram `_u` + 4 dígitos hexadecimais). O validador recusa qualquer outro identificador e, depois de `rt.`, aceita só os nomes que o gerador emite (`EMITTED_RT` em `codegen-debug.js`): o código gerado nunca alcança `rt.setOutputSink`, `rt.setLimits` ou o registro. Nomes de variáveis ou de funções que colidem depois da conversão para ASCII dão `nameCollision`; aninhamento acima de 200 níveis dá `nestingTooDeep`.
- `env` é o workspace do script: objeto sem protótipo (`Object.create(null)`), acessado só com colchetes e chave em JSON (`env["x"]`), preservado entre execuções.
- Antes de cada instrução, `yield (ln = <linha>)`. Cada gerador fica num `try/catch` que chama `rt.atLine(e, ln, função)`: o quadro mais interno define a linha do erro.
- Funções do registro pedidas como valor: `rt.callFunction(nome, args, nargout)`; como instrução: `rt.callStmt(nome, args, io)`, que aplica as regras de [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md) ("Integração com o executor"): `toc` sem saída escreve `Elapsed time is X seconds.`, os valores de `tic`, `rng`, `fprintf`, `warning`, `error` e `assert` são descartados, e funções sem saída (`disp`, `clc`...) não criam `ans`. Pedir valor de função sem saída dá `noOutput`. Funções do usuário: `yield* uf_x(...)`; valores de função: `yield* rt.indexOrCall(...)`.
- Campos: `G.num` vira `rt.getField(G, "num")`, que só aceita sistemas e usa `sysProperty`; em outros valores é `fieldAccess` (structs estão fora da v1).
- Valores de função (`@sin`, `@minhaFuncao`, `@(x) x.^2`): `{type: 'function', name, text, call, callSync}`. `call` é gerador (permite passo a passo); `callSync` roda até o fim e é usado por `ode45`, `ode23`, `fzero`, `integral`, `fminsearch` e `fminbnd`. Funções anônimas capturam por valor as variáveis usadas no momento da criação.
- Exibição e publicação seguem a seção 9: `io.display` sem `;`, `ans` para expressões, `io.publish` em `disp(x)`/`print(x)` no escopo do script. Uma variável sozinha (`x`) é exibida com o próprio nome e não altera `ans`, como no MATLAB. **Só as variáveis exibidas são publicadas no painel do workspace** (decisão do autor): o `;` serve também para não encher o painel com variáveis auxiliares que não precisam ser acompanhadas. Todas continuam no workspace da sessão: a linha de comando, a execução seguinte e `who` enxergam todas.
- Declarações: `io.decls` guarda os registros de `decl.js`; toda atribuição a variável declarada passa por `rt.checkAssign`.

## Protocolo do Worker

Página → Worker: `run {source, format, lang, kind}` (`kind: 'script'` no Run do editor, que recomeça as declarações; `'command'` na linha de comando, que as mantém), `pause`, `step`, `continue`, `breakpoints {lines}`, `setFormat {format}`, `restore {snapshot}`.

Worker → página, com `seq` crescente: `out {text}` (em lotes de até ~50 ms ou 200 itens), `ws {vars, replace?}` (valores completos até 10⁶ elementos, senão resumo; `replace: true` substitui o painel depois de um Stop), `line {line}`, `paused {line}`, `error {error: {code, params, message, line, func}}`, `clc`, `cleared {names, all}`, `format {format}`, `snapshot {env, decls, skipped}`, `fig {ops, current}` (figuras, ver "Figuras"), `done {stats: {ms, statements, ok}}`. O host acrescenta `stopped` quando o usuário para a execução.

No início de cada execução o condutor instala os canais do runtime: `setOutputSink` (texto de `fprintf`, `disp`, `toc`...), `setWarningSink` (avisos chegam como `out` com `kind: 'warning'` e prefixo traduzido: "Aviso: ", "Warning: ", "Advertencia: "), `setSession` (ganchos de `format`, `clc`, `clear`, `who`) e chama `resetWarningState()`. Erros de `error`/`assert` (`userError`) mostram exatamente o texto do usuário.

**Limites (seção 4, revisão de segurança):** o texto do console é limitado a 4 MB por execução (o resto é descartado com aviso traduzido) e a página guarda no máximo 10 000 linhas e 2 MB de texto; largura e precisão de campos de `sprintf`/`fprintf`/`num2str` vão até 10 000; o snapshot do workspace guarda até 2,5·10⁷ elementos (≈ 200 MB) e omite as variáveis que passarem disso (`skipped`); o validador do código emitido também roda no Worker. A estimativa de memória total de 500 MB da seção 4 ainda não existe (o navegador não informa a memória de um Worker; só há o limite de 10⁷ elementos por matriz).

O Worker é criado a partir de um Blob mínimo que só importa `runtime-worker.js` por URL absoluta, para herdar a CSP da página (resultado da fase 0, seção 3). Antes de carregar código gerado, ele neutraliza `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, `MessageChannel`, `Worker`, `SharedWorker`, `FileReaderSync`, `WebAssembly`, `postMessage` (o condutor guarda a sua cópia antes) e `navigator.storage`, `navigator.locks` e `navigator.gpu`. O único caminho de código dinâmico é o `import()` do Blob com o texto emitido pelo tradutor.

## Host

`createSession({workerUrl, onMessage, onLongRun})` → `{run, stop, pause, step, cont, setFormat, setBreakpoints, dispose}`. Stop encerra o Worker com `terminate()`, cria outro e restaura o último snapshot do workspace. Não há tempo máximo por padrão; `onLongRun` é chamado depois de 10 s (seção 4). O console guarda as últimas 10 000 linhas, com aviso traduzido quando há corte.

## Código gerado (modo rápido, fase 4)

`translate(fonte, {mode: 'fast'})` (`codegen-fast.js`, subclasse do gerador da depuração) emite `export function main(rt, env, io)` e `function uf_x(rt, io, nargout, args)` comuns, sem `yield`: as variáveis do script são locais `v_*`, copiadas para `env` num `finally` (o workspace final é observável mesmo depois de um erro); `ln = N;` antes de cada instrução e o mesmo `try/catch` com `rt.atLine`, de modo que o código e a linha de um erro são os mesmos da depuração (requisito 1); sem exibição implícita (`ans` continua atribuído); `disp(x)`/`print(x)` de variável publicam como na depuração; declarações idênticas (`io.decls`, `rt.checkAssign`). Valores de função usam versões síncronas (`userHandleSync`, `makeAnonSync`, `indexOrCallSync`) com a mesma forma `{type: 'function', call, callSync}`. O validador tem regras próprias para o modo rápido (só `function main`, `function uf_*` e `function (` anônima como argumento; nada de `yield` nem `function*`) e a lista `EMITTED_RT_FAST`. Nomes do script que colidem depois da conversão para ASCII (`ω` e `_u03C9`) são `nameCollision` nos dois modos.

**`clear` e `who`:** precisam do workspace real. Se o programa menciona `clear` ou `who` em qualquer lugar (instrução, função do usuário, função anônima ou handle `@clear`/`@who`), o modo rápido guarda as variáveis do script em `env["x"]`, como o modo de depuração (fica um pouco mais lento, mas o resultado é idêntico). Sem essas menções, as variáveis são locais `v_x`. O refinamento com a análise de variáveis não foi feito na fase 5 (ver "Pendente" em "Desempenho (fase 5)").

**Recursão:** limite fixo de **500 chamadas aninhadas** de funções do usuário nos dois modos (o `RecursionLimit` padrão do MATLAB), contado em `checkCall`/`outputs` de support.js. Antes o limite dependia da pilha nativa do navegador, que é menor no modo rápido; agora os dois modos param no mesmo ponto com `recursionTooDeep` e a linha da chamada. Se a pilha nativa estourar antes (funções anônimas recursivas, por exemplo), `atLine` também traduz o estouro para `recursionTooDeep` (sem usar expressão regular, que falha na borda da pilha).

**Gerador aleatório:** cada Run do editor (nos dois modos) recomeça na semente 0, de modo que `rand`/`randn` dão a mesma sequência em Run e Fast Run. A linha de comando continua a sequência da sessão; `rng(s)` muda a semente normalmente.

**`format` no Fast Run:** o Fast Run roda num Worker novo, mas a mudança de `format` é enviada à página (mensagem `format`) e passa a valer para a sessão de depuração e a linha de comando, como se o comando tivesse sido digitado. Decisão provisória, a confirmar pelo autor.

Na fase 4 a velocidade era a das operações genéricas (`rt.plus`, `rt.forValues`): um laço escalar de 10⁶ iterações levava ~100 ms no modo rápido e ~240 ms no de depuração (Node). A fase 5 (seção "Desempenho (fase 5)", abaixo) acrescenta a análise de tipos, o caminho rápido de escalares e os laços nativos.

## Execução no modo rápido (Fast Run)

`session.run(source, {mode: 'fast', format, lang})` cria um Worker NOVO por execução (mesmo Blob bootstrap); o Worker de depuração e o seu workspace não são tocados e cada Fast Run começa com workspace vazio (docs/SCRIPT-STUDIO.md, seção 4 e decisão 2). Só uma execução por vez (`run` devolve `false` se houver outra). Stop = `terminate()` do Worker rápido (sem restore, sem criar outro Worker) e a UI recebe `stopped`; no fim normal o host encerra o Worker depois do `done`.

Página → Worker: `run {mode: 'fast', source, format, lang}`. O Worker traduz com `mode: 'fast'` (sem `knownVariables`), carrega o módulo por Blob `import()`, instala os mesmos canais do runtime que a depuração (`setOutputSink`, `setWarningSink`, `resetWarningState`, `setSession`) e chama `main(rt, env, io)` de forma SÍNCRONA (`Conductor.runFast`): sem `yield`, `line`, pausa nem passo. A saída (`out`) e as variáveis publicadas (`ws`) saem em lotes por tempo (~50 ms, avaliados a cada `io.write`/`io.publish`, e acima de 200 itens), porque `postMessage` de um Worker ocupado é entregue mesmo durante o laço. Um laço que não escreve nada só entrega o que ficou pendente no fim ou na próxima escrita. Ao terminar: `out`, `ws` (só o que foi publicado explicitamente por `io.publish`/`disp`; as demais variáveis ficam em `env` mas não vão ao painel), `error` (mesma forma e mesmo código/linha da depuração) e `done {stats: {ms, statements: 0, ok}}`. Não há `snapshot`: o workspace do modo rápido não volta à sessão de depuração. `format` mudado por um Fast Run é repassado ao Worker de depuração (só o formato numérico). Falha ao carregar o Worker rápido vira `error workerFailed` + `done`.

Na página experimental, Fast Run chama `run(source, {mode: 'fast'})`; enquanto roda, Run e Fast Run ficam desabilitados e Stop habilitado, e a barra de status mostra o modo ("rápido" / "fast" / "rápido"). O painel de workspace é esvaziado no início e mostra o que o Fast Run publicar; o Run seguinte volta ao workspace da depuração (`session.restoreWorkspace()`). Se `translate` devolver `unsupportedMode`, o erro aparece como qualquer erro de tradução.

## Desempenho (fase 5)

**Estado: parcialmente implementada.** A meta de aceitação (laço escalar de 10⁷ iterações pelo menos 20× mais rápido que a depuração) foi atingida; o item "tamanho fixo" foi implementado na parte provadamente segura; o restante está listado em "Pendente" e **não** deve ser tratado como pronto.

### O que o modo rápido faz hoje

- **Análise de tipos** (`translate/types.js`), uma por escopo (script ou função), insensível ao fluxo: cada variável recebe UM tipo para o escopo todo, a junção dos tipos de todas as atribuições: `num` (sempre um `number`), `bool` (sempre `boolean`), `rd` (double real: `number` ou matriz real não lógica; vem de `zeros`/`ones`/`eye`/`rand`/`randn`/`linspace` e `a:b` com argumentos `num`, de literais `[...]` só com `num`/`rd` e de `A(i) = v` com `v` `num`) e `unknown` (o resto, tratado pelas rotinas genéricas como na depuração). Variável declarada com `complex`, `bool`, `char` ou `sys` é sempre `unknown`, porque `rt.checkAssign` pode mudar o valor guardado (`complex z = 1` guarda um complexo). O tipo de uma expressão depende só dos tipos dos operandos (requisito 2); `A(i)`/`A(i,j)` de variável `rd` com índices `num` é `num`.
- **Escalares nativos** (`codegen-fast.js`): `+ - * / .* ./` e comparações entre dois `num` viram o operador do JavaScript (mesmo resultado bit a bit que `ops.js`); `x^2` vira `x*x`; funções escalares do registro (`NUM_FUNCTIONS`: `sin`, `exp`, `mod`...) por `rt.callNum1`/`callNum2`; condições `bool` sem `rt.truthy`; leitura direta de variável certamente atribuída (sem `?? rt.undefinedName`).
- **Laços nativos:** `for k = a:s:b` com `rt.forRange` (mesmos valores de `a:s:b`, sem alocar o vetor) e `for` nativo; a depuração usa os mesmos valores (`rt.rangeValues`).
- **Declarações:** `runtime/decl.js` (`checkAssign` com tamanho fixado na primeira atribuição); `varsize` desliga a verificação de tamanho.
- **Escrita sem cópia:** `A(i) = v` e `A(i,j) = v` escrevem no próprio array quando a matriz pertence só à variável (`rt.subsasgnOwned`, campo interno `owner`; toda leitura que cria outra referência passa por `rt.share`). Semântica de valor testada nos dois modos (`tests/script-copy-on-write.test.mjs`).
- **Tamanho fixo no laço** (seção 6.3 de SCRIPT-STUDIO.md; `codegen-fast.js` `scanUses`/`hoistLoop`, `support.js` `hoistReal`). Em cada laço `for` (intervalo) ou `while`, uma variável `A` é "içada" quando TODAS as condições valem: (1) no laço aparece só como `A(i)` ou `A(i,j)` com 1 ou 2 índices e sem `end` (nome sozinho, `A()`, `A(:)`, `A(end)`, argumento de função, captura por função anônima, `A = ...`, alvo de `for` ou de atribuição múltipla e declaração fazem a variável ficar de fora); (2) toda escrita `A(i...) = v` tem índices e valor `num`; (3) está certamente definida antes do laço (parâmetros e variáveis criadas dentro do laço ficam de fora); (4) não tem declaração além de `real` (`int` exigiria a verificação do inteiro; `complex` converte) e não vem de uma execução anterior (`knownVariables`); (5) só no escopo com variáveis locais (nada com `clear`/`who` no programa). Antes do laço (e depois de avaliado o intervalo, que pode ler `A` e tirar a posse), o código chama `rt.hoistReal(A, escreve, "A")`: devolve a própria matriz se for real, não lógica e não complexa (copiando-a uma vez, com posse da variável, se o laço escreve e ela está compartilhada) ou `null`; o `Float64Array` e as dimensões são lidos uma vez em locais do código gerado (`a<n>`, `t<n>`). Dentro do laço: `(i >= 1 && i <= n && rt.isInt(i)) ? a[i - 1] : <caminho genérico>` (2-D: limites por dimensão e `a[(j - 1) * linhas + (i - 1)]`); a escrita faz o mesmo `if/else`. Qualquer índice fora dos limites, não inteiro, 0, negativo, NaN ou Inf, e qualquer matriz que não seja real (vazia, escalar, lógica, complexa), cai no caminho genérico já avaliado, que dá o mesmo valor ou o mesmo erro, com o mesmo código, parâmetros e linha da depuração (índices avaliados antes do valor, como no genérico); o genérico ainda zera as dimensões içadas, porque pode ter criado outro array (crescimento). Variáveis declaradas `real` deixam de copiar a matriz a cada escrita. O validador do modo rápido aceita `a<n>[...]` só com aritmética de `t<n>` e números (`validate.js`). Testes: `tests/script-fixed-size.test.mjs` (paridade, enumeração de mais de 1600 combinações de índice, forma do código).

### Medição

Ferramenta: `node scripts/bench-script-studio.mjs [filtro]` (`BENCH_REPS=5` para mais repetições). É uma ferramenta de desenvolvimento e não faz parte de `npm test`. O modo de depuração é medido com o gerador consumido direto, sem condutor nem Worker, ou seja, o custo mínimo dele; na página (condutor, lotes de saída, pausa) o modo de depuração é mais lento, e o ganho real do Fast Run é maior que o da tabela. A saída de cada caso é comparada entre os dois modos; o script termina com código 1 se divergir.

**Ambiente:** Node v22.23.5 (V8), Linux, Intel Xeon 2,10 GHz (2 vCPUs, máquina virtual de nuvem), sem outra carga relevante. Mediana de 5 repetições depois de uma execução de aquecimento. Os tempos variam entre máquinas e execuções (±20% nos casos curtos); compare a coluna de ganho e repita o script na sua máquina.

| Caso | Depuração (ms) | Rápido (ms) | Ganho |
| --- | ---: | ---: | ---: |
| laço escalar 1e7 (`s = s + 1/k^2`) | 820 | 22 | 36,7× (meta 20×: atingida) |
| laço escalar com `if` (1e7) | 1275 | 120 | 10,6× |
| `while` escalar (1e7) | 1163 | 6 | 179,2× |
| laços aninhados com `A(i,j)` (500×500, só preenche) | 47 | 5 | 10,3× |
| preencher e ler 500×500 em laço duplo | 173 | 5 | 35,8× |
| declarada `real` 100×100 (preencher e ler) | 139 | 1 | 143,1× |
| crescimento `y(end+1) = k` em laço (3·10⁴) | 590 | 579 | 1,0× |
| leitura `A(i)` em laço (1e6) | 507 | 52 | 9,8× |
| função do usuário em laço (1e6) | 212 | 40 | 5,3× |
| `sin`/`exp` escalares (1e6) | 498 | 103 | 4,8× |
| vetorizado `sin` (1e6 elementos × 20) | 558 | 542 | 1,0× |
| complexo escalar em laço (2e5) | 197 | 164 | 1,2× |

Efeito do tamanho fixo, mesma máquina, modo rápido antes e depois (ms): leitura `A(i)` 1e6, 302 → 52; preencher e ler 500×500, 68 → 5; só preencher 500×500, 8 → 5 (a escrita já era sem cópia); declarada `real` 100×100, 139 → 1 (antes copiava a matriz inteira a cada escrita; no modo de depuração continua copiando, por isso o caso só usa 100×100: com 500×500 a depuração leva minutos).

Leitura dos números: o ganho é grande onde o código é escalar ou indexa com `number`; casos com complexos, rotinas vetorizadas (o tempo está dentro do runtime, igual nos dois modos; 1,0× é ruído) e crescimento por indexação não ganham. O laço escalar com `if` ainda paga `rt.callNum2("mod", ...)`.

### Pendente (não implementado nesta fase)

- **Crescimento com capacidade reservada** (`y(end+1) = v`, `A(k) = v` com `k = numel + 1`): não implementado. Exige buffer maior que o tamanho lógico (`re.length > rows * cols`), e o runtime inteiro assume `re.length === rows * cols` (por exemplo `decl.js`, formatação, `canon`, todas as rotinas que percorrem `re`): é mudança de contrato do tipo matriz, a fazer com todas essas rotinas e seus testes. Hoje cada crescimento realoca e copia (O(n²) no total; `y(end+1) = k` com 3·10⁴ elementos leva ~0,6 s nos dois modos). Enquanto isso, um laço com crescimento por índice fora do limite continua correto: a escrita genérica zera o acesso direto do laço.
- **Aviso de variável que cresce dentro de laço** ("pré-aloque com `real y = zeros(1,n)`", seção 6.3 de SCRIPT-STUDIO.md): não implementado. O único canal de avisos que existe é `setWarningSink` (avisos do usuário em tempo de execução, impressos no console, iguais nos dois modos); não há canal de diagnóstico de desempenho nem painel (fase 7). Acrescentar o aviso por esse canal mudaria a saída dos scripts.
- **Especialização de funções por tipo** (seção 6.2: variantes `sin_ra`, `sin_ca`, `csin`...): fora do escopo desta fase. Hoje só as funções escalares de `NUM_FUNCTIONS` têm variante direta (`callNum1`/`callNum2`); o resto passa pelo despachante genérico.
- **Tipos:** sem tipo para complexo escalar (sem o "complexo sem objetos", `z_re`/`z_im`), matriz real fora de `rd` (resultado de aritmética de arrays, `size`, funções do registro em geral são `unknown`), nem análise por fluxo (um tipo por escopo). Parâmetros de função são sempre `unknown`, então `v(k)` de parâmetro não usa o acesso direto.
- **Tamanho fixo, limites:** `A(:)`, `A(:,j)`, índices vetoriais, `A(end)` e escritas com valor ou índice não `num` ficam no caminho genérico (a variável deixa de ser içada no laço); não há prova de que `for i = 1:size(A,1)` está dentro dos limites (a verificação de limites continua em cada acesso, barata); variável usada no intervalo de um `for` interno (`for j = 1:numel(A)`) não é içada no laço externo. Linhas e colunas do crescimento (`A(:,end+1) = c`) não têm caminho próprio.
- **Outras otimizações da seção 6.3** não implementadas: constantes calculadas na tradução, reaproveitamento de memória em `y = A*x`, funções anônimas especializadas (`ode45`), fusão de laços, `mod`/`rem` nativos, SIMD/WebAssembly.

## Depuração (fase 8)

**Estado: núcleo e interface prontos** (a UI está descrita em "Interface da depuração", abaixo). Condutor, Worker, host e tradutor implementam breakpoints, passos, pilha de chamadas, variáveis locais e Run Section/Selection, cobertos por `tests/script-debug.test.mjs`. A interface da página experimental está em "Interface da depuração", abaixo.

### Estados e regras

Estados do condutor: `idle`, `running`, `paused`. Só o modo de depuração (Run, Run Section, Run Selection, linha de comando) depura; **o Fast Run ignora breakpoints, pausa e passos** (não há `yield`; as mensagens são aceitas e não têm efeito).

- **Breakpoints** são linhas pedidas pela página (conjunto, substituído a cada mensagem, atualizável durante a execução e durante a pausa). Cada linha vale a **próxima linha executável** (menor linha com instrução >= a pedida), como no MATLAB; depois da última instrução fica sem efeito (`resolved: null`). Linhas executáveis: as instruções do script e das funções locais, os `elseif`/`case`, a linha de um laço/`if` e o `end` de cada função do usuário (o código de depuração pausa ali, com as saídas já atribuídas, antes de voltar ao chamador). A linha `function f(...)` e os `end`/`else` de blocos não são executáveis. O tradutor devolve `executableLines`.
- **Granularidade:** cada instrução (cada `yield`) é um ponto de parada, não cada linha: `a = 1; b = 2` tem dois passos e um breakpoint na linha para nas duas; um breakpoint no corpo de um laço pausa a cada iteração.
- **Step Into** (`step`, `mode: 'into'`, o padrão): próxima instrução em qualquer quadro; entra na função do usuário chamada. **Step Over**: próxima instrução no mesmo quadro ou num mais externo (chamadas rodam sem parar, exceto em breakpoints). **Step Out**: primeira instrução num quadro mais externo que o atual; ao sair de uma função isso é o `end` do quadro chamador (se ele ainda não terminou) ou a próxima instrução dele. **Continue**: até o próximo breakpoint ou o fim. **Pause**: pausa na próxima instrução (`reason: 'pause'`). `step` com a execução rodando equivale a Pause. Um breakpoint tem prioridade sobre o passo em andamento. **Stop** continua sendo `terminate()` do Worker (o host reenvia os breakpoints ao Worker novo).
- **Funções anônimas** não têm quadro nem linhas: o corpo é uma expressão e Step Into passa por cima dela (se ela chama uma função do usuário, Step Into entra nessa função). **Funções chamadas por rotinas do registro** (`ode45`, `ode23`, `fzero`, `integral`, `fminsearch`, `fminbnd`) rodam por `callSync` e **não são depuráveis**: breakpoints dentro delas não param e elas não aparecem na pilha de pausas.
- **Pilha de chamadas:** o mais interno primeiro (`index` 0); o último quadro é o script (`kind: 'script'`, nome = `name` da mensagem `run`, padrão `script`). `line` é a linha atual do quadro (nos quadros chamadores, a linha da chamada). Cada quadro tem escopo próprio.
- **Variáveis:** o quadro de função mostra seus parâmetros, saídas e locais já atribuídos; o quadro do script mostra **todo o workspace da sessão** (`env`), não só o que foi publicado no painel. Mesmo formato e limites de `ws` (`wsEntry`: valor completo até 10⁶ elementos, senão resumo; valores opacos como funções, só resumo).
- **Pilha do erro:** a mensagem `error` ganha `stack: [{name, kind, line}]`, a mais interna primeiro, com a linha em cada quadro (inclui funções chamadas por `callSync`). `error.line` e `error.func` continuam o quadro mais interno.
- **Paridade:** sem breakpoints nem passos, a saída, os erros (código, linha, func), o workspace e o snapshot são os de antes; o que mudou no código gerado é só o registro dos quadros (`rt.enterFrame`/`rt.leaveFrame`/`rt.atLine(..., io)`) e o `yield` no `end` de cada função (conta uma instrução a mais em `stats.statements`). O modo rápido não tem nada disso.

### Mensagens

Página -> Worker (o host tem os métodos correspondentes):

| Mensagem | Efeito |
| --- | --- |
| `run {source, kind, name?, breakpoints?, ...}` | `kind`: `script` (recomeça declarações e semente), `command`, `section`, `selection` (as duas últimas e `command` mantêm declarações, semente e workspace). `breakpoints` substitui o conjunto |
| `breakpoints {lines}` | define o conjunto (a qualquer momento). Resposta: `breakpoints {breakpoints: [{line, resolved}]}`; também é enviada no início de cada execução com breakpoints. Sem execução, usa as linhas executáveis da última tradução |
| `step {mode: 'into' \| 'over' \| 'out'}` | parado: retoma no modo (sem `mode`: `into`); rodando: pausa |
| `continue`, `pause` | como acima |
| `selectFrame {index}` | só parado; resposta `frame {selected, line, vars}`; índice inválido é ignorado |

`run` com `kind: 'section'` leva `line` (qualquer linha da seção) ou `index`; com `kind: 'selection'` leva `from` e `to` (deslocamentos UTF-16 do texto selecionado, `to` exclusivo). Host: `stepInto()`, `stepOver()`, `stepOut()`, `cont()`, `pause()`, `selectFrame(i)`, `setBreakpoints(lines)`, `runSection(source, {line|index})`, `runSelection(source, {from, to})`.

Worker -> página: `paused {line, reason: 'breakpoint' | 'step' | 'pause', frames: [{index, name, kind, line}], selected: 0, vars}` (a saída e o workspace pendentes são enviados antes), `frame {selected, line, vars}`, `breakpoints {...}` e, a cada retomada, nada além das mensagens de execução (`out`, `ws`, `line`...). Erros de Run Section/Selection sem trecho: `noSection`, `emptySelection`, `badSelection` (mensagens em pt-BR em `support.js`; a página as traduz para pt-BR, en e es pelas chaves `err_noSection`, `err_emptySelection` e `err_badSelection` de `locales.json`).

### Run Section e Run Selection

`exec/debug.js` (`sectionRanges`, `prepareRun`, `resolveBreakpoints`; sem DOM). **Seções:** uma linha cujo texto, sem espaços nas pontas, começa com `%%` (o lexer já a reconhece como token `section`; o resto da linha é o título, e o parser a devolve como nó `Section` e em `translate().sections`) abre uma seção que vai até a linha antes do próximo `%%`; o trecho antes do primeiro `%%` é a seção 0. Só valem os `%%` do nível do script (não dentro de `for`/`if`/funções); se o arquivo tem erro de sintaxe, valem os do lexer.

Em vez de recortar o texto, o trecho é **mascarado**: tudo fora dele vira espaço, mantendo as quebras de linha, de modo que o texto tem o mesmo tamanho, linhas e colunas do original e os erros de sintaxe e de execução já saem com a linha do arquivo original. As funções locais do arquivo continuam disponíveis (a seção sempre as leva; na seleção, as que ficam inteiras fora ou dentro dela). Se o arquivo inteiro tem erro de sintaxe, as funções não são levadas. Os trechos executam no workspace atual da sessão de depuração, com breakpoints, passos e pilha como no Run.

### Interface da depuração (página experimental)

`experiments/script-studio/` liga o protocolo acima à tela; o código está em `app.js` (barra, painel, mensagens), `editor.js` (margem e seções) e `editor-core.js` (`mapBreakpointPositions`, `sectionRanges`, sem DOM).

- **Barra principal:** Run, Fast Run, Run Section, Run Selection | Pausar, Continuar, Passo sobre, Passo dentro, Passo fora | Stop. Habilitação por estado: **ocioso** (Run, Fast Run, Run Section e Run Selection; o resto desabilitado), **executando** em depuração (Pausar e Stop), **executando** em Fast Run (só Stop; Pausar e passos não existem no modo rápido), **pausado** (Continuar, os três passos e Stop). A linha de comando fica desabilitada enquanto houver execução, pausada ou não. Com a execução pausada o aviso de "executando há 10 s" é suprimido.
- **Atalhos:** seguem o MATLAB, com uma exceção para não quebrar quem já usa a página.

  | Ação | Atalho | Observação |
  | --- | --- | --- |
  | Run | Ctrl+Enter, F5 | Ctrl+Enter sempre foi Run aqui (no MATLAB é Run Section); mantido |
  | Continue | F5 (pausado) | no MATLAB F5 também continua |
  | Stop | Shift+F5 | só com execução em curso |
  | Step Over / Into / Out | F10 / F11 / Shift+F11 | só pausado; fora da pausa o navegador mantém F11 (tela cheia) |
  | Run Selection | F9 | como no MATLAB (avaliar seleção) |
  | Alternar breakpoint | F12 ou clique na margem | como no MATLAB; F9 não serve porque é o Run Selection. Nos navegadores F12 também abre as ferramentas de desenvolvedor: a página consome o evento, mas isso pode variar |
  | Run Section | Ctrl+Shift+Enter | Ctrl+Enter ficou com Run; o botão e a dica mostram o atalho |

  Todos têm botão equivalente (inclusive o "Breakpoint", "Limpar breakpoints" e "Depuração" da barra do editor), então nada depende de tecla de função (teclados de celular, F12 reservada).
- **Breakpoints:** margem própria do CodeMirror antes dos números de linha. Clique (ou F12, ou o botão) alterna; os marcadores seguem as edições do texto (inserir linhas acima os desloca, apagar a linha os remove, Enter no início da linha leva o breakpoint com o texto) e o conjunto de linhas vai ao host (`setBreakpoints`) a cada mudança, inclusive durante a pausa. A resposta `breakpoints {resolved}` troca o marcador: ponto cheio (vale onde está), ponto tracejado na linha pedida e ponto com halo na linha efetiva (`movido`/`resolvido`: a linha pedida não tem instrução) e ponto apagado e riscado (sem efeito, depois da última instrução). Cada marcador tem `role="img"` e `aria-label` traduzido; como a margem do CodeMirror é `aria-hidden`, o painel Depuração repete a lista de breakpoints como botões (ir à linha, remover).
- **Linha atual:** a do quadro selecionado, com fundo da linha, marca na margem e seta (`▶`), e rolagem até ela. Quadros chamadores (selecionados na pilha) usam outro estilo (contorno tracejado, seta esmaecida).
- **Seções:** linhas `%%` (as do núcleo, `sectionRanges`, recalculadas 150 ms depois de parar de digitar) ganham divisória e negrito; a seção do cursor tem fundo sutil (só quando há mais de uma). Run Section envia a linha do cursor.
- **Painel Depuração** (coluna direita, abaixo do Workspace; com o painel Figuras visível, empilhado depois do Workspace; no celular é a aba Depuração): pilha de chamadas (botões; o quadro selecionado tem `aria-current` e destaque; clicar envia `selectFrame`), variáveis do quadro (a mesma tabela do Workspace, `fillVarRows`) e breakpoints. Abre sozinho ao parar e fecha ao terminar, a menos que tenha sido aberto pelo botão "Depuração".
- **Erro:** `error.stack` com mais de um quadro vira linhas clicáveis no console ("g · linha 4"), que levam o cursor à linha.
- **Limites:** com o `<textarea>` de reserva não há margem de breakpoints (Pausar, passos, Run Section e Run Selection funcionam). Funções chamadas por `ode45`, `fzero` etc. não são depuráveis (ver acima).
- **Verificação:** `tests/script-studio-ui.test.mjs` (traduções, mapeamento dos breakpoints, seções, atalhos no código) e `node scripts/check-script-studio-browser.mjs --only-debug` (Chrome: clique real na margem, pausa, pilha, variáveis, passos, Continue, breakpoint durante a pausa, Pausar/Stop, edição, marcadores resolvido/sem efeito, F12, seções, Run Section/Selection, pilha do erro, CSP). Não testado com leitor de tela, Firefox, Safari nem toque.

## Ajuda (help.html e comando help)

## Interface e editor (página experimental)

A página `experiments/script-studio/` (fora do catálogo, do service worker e do manifesto offline) usa o **CodeMirror 6** vendorizado (`assets/vendor/codemirror/`) como editor, carregado por `import()` dinâmico e **montado num ShadowRoot**: sob a CSP da página (`style-src 'self'`, sem `unsafe-eval`) o `style-mod` só funciona com `adoptedStyleSheets`, então a CSP não foi alterada e o CSS da página não entra no editor (o tema usa as variáveis de cor do site, que atravessam o shadow, e acompanha a troca claro/escuro). Se o import falhar, a página usa o `<textarea>` anterior e avisa no console.

| Arquivo | Conteúdo |
| --- | --- |
| `experiments/script-studio/editor.js` | Montagem do CodeMirror (extensões, tema, atalhos, autocompletar, ajuda F1, lint, linha em execução e do erro) |
| `editor-language.js`, `editor-core.js`, `greek.js`, `editor-phrases.js` | Sem DOM: linguagem (modo `octave` do legacy-modes + wrapper com as listas do lexer), autocompletar e diagnósticos, letras gregas, frases traduzidas |

- **O que o editor usa da execução:** `parse` (lint: erros de sintaxe com linha e coluna, 500 ms depois de parar de digitar), `lookup`/`names` do registro e `HELP_FORMS` (autocompletar e ajuda sob o cursor, via `help-core.js`), o workspace publicado pelo Worker (variáveis oferecidas), e as mensagens `line` e `error` (linha em execução e linha do erro como decorações de linha e na margem). Erros de nome, tipo ou execução não aparecem no lint; só ao executar.
- **Atalhos:** Ctrl+Enter e F5 executam (Run); os da depuração estão em "Interface da depuração". Tab insere 4 espaços (recua as linhas selecionadas), Shift+Tab desfaz o recuo, Ctrl+Z / Ctrl+Y desfazem e refazem, Ctrl+F busca, Ctrl+D e Ctrl+clique fazem seleção múltipla, Ctrl+Espaço abre as sugestões, **F1** (ou Ctrl+Shift+clique, ou o botão "Ajuda (F1)") mostra a ajuda da função sob o cursor e F1 de novo abre `help.html#nome`. `\nome` + Tab insere a letra grega (Enter nunca aceita esta sugestão). **Esc** fecha o que estiver aberto e, não havendo nada, tira o foco do editor.
- **Não feito:** avisos da análise de tipos no painel Problemas (o tradutor ainda não expõe um canal de diagnósticos; só há erros de sintaxe), Firefox/Safari e leitores de tela. Gráficos, abas, Problemas, persistência e formatador: ver as seções abaixo. Offline: a página ainda não está no manifesto; ao entrar, listar `assets/vendor/codemirror` em `offlineDependencies`.
- **Verificação:** `tests/script-studio-ui.test.mjs` (sem DOM: realce, indentação, autocompletar, lint, frases, CSP) e `node scripts/check-script-studio-browser.mjs` (Chrome sem interface; digita, executa, confere realce, autocompletar, lint, Esc, tema, CSP sem violações e a reserva). Não testado com leitor de tela, Firefox, Safari nem toque real.

A ajuda é uma página à parte (`experiments/script-studio/help.html`), aberta pelo botão `?` da Command Window (nova aba) e pelo comando `help`. Ela não executa código do usuário e tem a mesma CSP por `<meta>` da página do Studio.

| Arquivo | Conteúdo |
| --- | --- |
| `assets/js/script/runtime/help-forms.js` | Formas de uso de cada função registrada (`call` e `text`, em pt-BR), categoria, funções relacionadas e `HELP_PRELUDE` (variáveis dos exemplos). Fica fora de `registry.js` de propósito |
| `experiments/script-studio/help-core.js` | Sem DOM: junta registro e formas, `parseHelpCommand`, `formatHelpText`, `suggestNames`, busca |
| `experiments/script-studio/help.html`, `help.js`, `help.css` | A página: barra lateral com busca e categorias (menu recolhível abaixo de 820 px), âncora por função (`help.html#sin`; nomes alternativos como `realsqrt` também funcionam), botão de copiar em cada forma (SVG inline, `aria-live`, `navigator.clipboard` com fallback por seleção de texto) |
| `experiments/script-studio/help-content/` | `language.js` (A linguagem e as diferenças em relação ao Octave/MATLAB), `tutorials.js` e `outputs.json` (saída de cada exemplo, gerada por `node scripts/build-help-outputs.mjs`) |

- **Sem lista duplicada:** a página lista as funções a partir de `functionNames()`/`lookup()`; só as formas, as categorias e os textos dos tutoriais são escritos à mão.
- **Teste proposital:** toda função registrada precisa de ao menos uma forma em `help-forms.js` (`tests/script-help-forms.test.mjs`). Quem acrescentar funções ao registro vê esse teste falhar até documentá-las; funções deixadas de fora precisam constar em `HELP_OMITTED` com justificativa (hoje a lista é vazia). O mesmo teste confere que nenhuma forma cita função inexistente, que todas são analisadas pelo parser e que todas **executam** no runtime depois de `HELP_PRELUDE` (só as de `error`, marcadas `throws`, terminam em erro).
- **Tutoriais sem saída inventada:** `tests/script-help-content.test.mjs` executa cada exemplo no modo de depuração e no rápido (resultado, erro e linha iguais; saída explícita igual; exemplos com exibição implícita são marcados `mode: 'debug'` e a página avisa que a saída é a do Run) e compara a saída mostrada com a gerada naquele momento. Depois de mudar um exemplo, rode `node scripts/build-help-outputs.mjs`.
- **Idiomas:** a interface da ajuda (menus, rótulos, categorias, mensagens, botão `?`) está em pt-BR, en e es (`locales.json`). O **conteúdo** (descrições do registro, textos das formas, tutoriais e a seção sobre a linguagem) está só em pt-BR, porque não há tradução revisada; a página e a Command Window avisam isso nos outros idiomas.
- **`help` na Command Window:** `help` abre a página (nova aba, com o link impresso no console por causa de bloqueadores de janelas); `help nome` e `help("nome")` imprimem a descrição, as formas, as funções relacionadas e o link `help.html#nome`; nome inexistente dá mensagem e até cinco sugestões parecidas. É tratado **só na camada da página** (`app.js`), antes do tradutor: o Script Studio não tem sintaxe de comando e nada muda na semântica dos scripts. Em um script ou no Fast Run, `help sin` dá `commandSyntax` e `help("sin")` dá `undefinedFunction`, igualmente nos dois modos. Uma variável chamada `help` tem precedência quando se digita só `help`.
- **Não verificado sem navegador real:** além dos testes de Node, a página foi carregada no Chrome sem interface (montagem, busca, cópia, idioma, `help` no console); não há teste automático de leitores de tela, Safari ou Firefox.

## Arquivos e abas (fase 7)

Código sem DOM (testado em Node, `tests/script-studio-files.test.mjs`): `files-core.js` (modelo de abas, nomes, UTF-8, formato da sessão), `files-store.js` (sessão no IndexedDB, sobre `assets/js/project-sessions.js`) e `formatChanges` em `editor-core.js`. A página (`app.js`, `editor.js`) só liga isso ao DOM.

- **Abas:** `role=tablist`/`tab` com `aria-selected` e tabindex móvel (setas, Home e End movem e ativam; Delete fecha). Cada aba tem seu **EditorState do CodeMirror** (texto, desfazer, seleção, breakpoints e marcas): trocar de aba não mistura o Ctrl+Z nem os breakpoints. Indicador de modificado (`●` e `aria-label`) quando o texto difere do último salvo. Limites: 20 abas, 1 000 000 de caracteres por arquivo.
- **Operações:** Novo (`untitled.evls`, nome único), Abrir (vários; `.evls`, `.evlm`, `.m` e `.txt`; File System Access quando existe, senão `<input type=file>`), Salvar, Salvar como, Renomear (extensão ausente vira `.evls`; nome repetido ou com `\ / : * ? " < > |` é recusado com mensagem) e Fechar (pergunta antes se há alteração não salva; fechar a última aba cria um arquivo vazio). O arquivo em execução não fecha enquanto roda.
- **Formato dos arquivos:** UTF-8 estrito, sem BOM ao salvar, quebras `\n`. Ao abrir, BOM é descartado, `\r\n` vira `\n`; arquivo que não é UTF-8, com NUL ou maior que 1 MB é recusado com mensagem (nada é aberto pela metade). Salvar usa `saveProject` de `assets/js/project-files.js` com tipos e MIME de texto: com File System Access grava no handle (Salvar reaproveita o handle; `.m` aparece como opção no seletor), sem ele baixa um arquivo `.evls` (ou a extensão da aba).
- **Sessão:** banco IndexedDB `eevl-script-studio`, chave `session` (JSON `{application:'script-studio', kind:'session', schemaVersion:1, data:{active, nextId, tabs:[{id,name,text,savedText?,breakpoints,cursor}]}}`), gravada 400 ms depois da última mudança e ao esconder a página. Recarregar devolve abas, textos (inclusive os não salvos), breakpoints, cursor e aba ativa. Sessão corrompida não derruba a página: avisa, começa do exemplo e guarda a cópia em `session-invalid`. Sem IndexedDB ou com cota cheia, avisa e o navegador pede confirmação ao sair com alterações não salvas. Nada vai ao servidor. O workspace e o histórico do console não fazem parte da sessão.
- **Execução:** Run, Fast Run, Run Section/Selection e a depuração valem para a **aba ativa**; a linha atual, a do erro e a pausa pertencem à aba em execução. **Funções de outros arquivos abertos não são visíveis na v1:** cada execução vê só o texto da própria aba (mais o workspace da sessão); chamar uma função definida em outra aba dá erro de nome não definido. Ver "Pendente".
- **Atalhos** (todos fora dos reservados do navegador: Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+Tab e Ctrl+PageUp/Down não são usados): Ctrl+S salvar, Ctrl+Shift+S salvar como, Ctrl+O abrir, **Alt+N** novo, **Alt+W** fechar, **Alt+PageDown / Alt+PageUp** próxima/anterior aba, **Ctrl+I** formatar (também Shift+Alt+F, como no VS Code; substitui "selecionar bloco pai" do CodeMirror).
- **Formatador:** Ctrl+I, Shift+Alt+F e o botão Indentar chamam `formatIndentation` (fase 1) pelo arquivo todo ou, havendo seleção, só pelas linhas tocadas (o alvo de cada bloco é calculado com o arquivo inteiro). Só troca o recuo no começo das linhas, nunca o resto do texto; uma única transação do editor, então **Ctrl+Z desfaz tudo em um passo**. Script com erro de sintaxe não é alterado: avisa "Corrija os erros de sintaxe antes de indentar".
- **Problemas:** seção sob o editor (recolhível, lembra o estado em `localStorage`), com o contador no cabeçalho, em cada aba e na barra de status. Lista os erros de sintaxe (`lintDiagnostics`, o mesmo do lint ao vivo) de **todos** os arquivos abertos, com arquivo, linha e coluna; clicar (ou Enter) ativa a aba e leva o cursor à linha. Atualiza 150 ms depois de cada edição. Sem erros: "Nenhum problema encontrado". **Avisos da análise de tipos:** ainda não há API (o tradutor não devolve diagnósticos de tipo/desempenho; `translate()` só produz erros de sintaxe e de nome), então o painel só traz erros.
- **Layout:** o painel do editor nunca deixa o CodeMirror abaixo de ~9,5 rem (em janelas baixas o painel rola); no celular os botões têm 44 px.
- **Verificação:** `scripts/lib/studio-files-checks.mjs` (chamado por `check-script-studio-browser.mjs`; `--only-files`): 18 verificações em Chrome (duas abas, desfazer e breakpoints por aba, recarregar, Run na aba ativa, salvar com download `.evls`, File System Access simulado, abrir `.m` e recusar não UTF-8, Problemas e clique na linha, Ctrl+I, fechar com confirmação, sessão corrompida, 0 violações de CSP). Não testado em Firefox/Safari, leitor de tela nem toque real.

## Figuras (fase 7)

**Estado: implementado** (gráficos 2-D de linhas, hastes, degraus, barras, dispersão e área; sem 3-D, imagens nem handles). Código: `assets/js/script/runtime/figures.js` (estado, sem DOM), `fn-graphics.js` (funções do registro), `figures-auto.js` (gráficos das funções de controle/sinais sem saída) e, na página, `experiments/script-studio/figures.js`, `figures-plot.js`, `figures.css`, `figures-locales.json`. Funções e semântica em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md) ("Gráficos").

**Estado no Worker.** Por sessão: figura atual, eixos atuais, `hold` por eixos, grade de `subplot`. Cada Run do editor e cada Fast Run **recomeçam sem figuras** (como as declarações e o gerador aleatório); a linha de comando, Run Section e Run Selection (fase 8) **continuam as figuras da sessão** (sem `reset`). Em pausa (breakpoint, passo) as figuras pendentes saem antes de `paused`, na ordem `out`, `ws`, `fig`, `paused`. Stop encerra o Worker de depuração: as figuras já enviadas continuam na página, mas o novo Worker começa sem estado (um `plot` seguinte recria a figura 1 e a substitui na página). Decisão provisória.

**Protocolo.** O condutor chama `rt.takeFigureOps()` em cada lote e envia, na ordem `out`, `ws`, `fig`, `line`:

```text
fig { ops: [ {op:'reset'} | {op:'close', id} | {op:'set', id, spec} ], current: id | 0, seq }
```

Várias alterações da mesma figura no lote viram uma só `set` com a especificação **completa**. A página aplica as ops em ordem. `spec = {id, sgtitle, current, axes: [Axes]}`; cada `Axes` tem `cell {m, n, r0, c0, r1, c1}` (posição na grade do `subplot`), `title`, `xlabel`, `ylabel`, `xscale`/`yscale` (`linear`|`log`), `xlim`/`ylim` (`null` = automático), `grid {x, y, minor}`, `equal`, `tight`, `barmode`, `hold`, `legend {show, labels, location}`, `texts` e `traces`. Cada série traz `kind` (`line`, `stem`, `stairs`, `bar`, `scatter`, `area`), `x`, `y` (arrays simples; NaN permanece, a página converte não finitos em lacunas), `name` (`''` = `data<k>` na legenda), `color` (hex explícito) ou `colorIndex` (posição na ordem padrão de cores), `lineStyle`, `lineWidth`, `marker`, `markerSize`, `markerFace`, `markerEdge`, `filled`, `sizes`, `barWidth`, `shape` e `decimated` (nº original de pontos, ou 0). Run e Fast Run produzem a mesma especificação (`tests/script-figures.test.mjs`, 11 casos com paridade; mensagens do condutor nos dois modos).

**Limites** (`FIGURE_LIMITS` em figures.js; acima, erro `figureLimit` com a linha): 20 figuras abertas, 16 eixos por figura, 100 séries por eixos, 500 000 pontos por figura. Linhas, degraus, área e dispersão com mais de 20 000 pontos são **decimadas** (mínimo e máximo de cada faixa, primeiro e último ponto e NaN; dispersão por passo) com aviso (`Graphics:decimated`) e `decimated` na série, que a página mostra numa nota; os dados do workspace não mudam. `stem` e `bar` acima de 5 000 pontos são recusados. A mensagem `fig` não é limitada além disso: a memória de um Worker não é controlável (seção 4 de SCRIPT-STUDIO.md).

**Página.** `createFigurePanel()` monta o painel Figuras (uma aba por figura, em `role=tablist` com setas) e a aba de navegação do celular, e o `app.js` só repassa as mensagens `fig` (`figures.apply(msg)`). Textos nos três idiomas em `figures-locales.json` (inclui as dicas da barra do Plotly, registradas como locale); idioma e tema vêm de `<html lang>` e `data-theme`, observados por `MutationObserver`. Desenho com Plotly 2.35.2 (`assets/vendor/plotly-2.35.2.min.js`, MIT, `plotly-LICENSE`), carregado sob demanda por `<script src>` relativo ao módulo; só traços SVG `scatter` e `bar` (nenhum WebGL). A ordem padrão de cores é a paleta do site (tokens `--blue`, `--green`, vermelho e laranja do Studio, mais roxo, ocre e ciano): claro `#1264a2 #e8710a #25765c #b3261e #7b4fa3 #8a5a00 #2a8a9b`, escuro `#78beee #f0a050 #82d5b1 #ff9a92 #c4a2e8 #f0c060 #7fd0dc`; só séries sem cor explícita avançam a ordem, e preto/branco explícitos acompanham o tema escuro.

- **Barra de ferramentas:** a modebar do Plotly (zoom por caixa, mover, aproximar, afastar, ajustar escala, restaurar), roda do mouse faz zoom, e o botão da câmera foi trocado por um que exporta PNG sem blob. O zoom do usuário sobrevive a redesenhos de tema/idioma (`uirevision`) e é descartado quando a figura recebe nova especificação. Botões do painel: **Exportar PNG** e **Limpar datatips**.
- **Datatips:** passar o mouse mostra x e y da série mais próxima (hover do Plotly, formatado pelo idioma). **Clique** num ponto fixa uma anotação com seta (fica no estado da figura, sobrevive a redesenhos); clicar de novo no ponto ou na anotação a remove, e **Esc** (com o mouse sobre o painel ou o foco nele) remove todas da figura. Anúncio em região `aria-live`. Os pontos do gráfico não são alcançáveis pelo teclado: limitação conhecida.
- **Exportação PNG:** `Plotly.toImage` gera o SVG (URL `data:`), desenhado num canvas com fundo do tema (escala 2) e baixado como `figure-N.png`.

**CSP e Plotly (sem afrouxar a CSP; `style-src 'self'`, `img-src 'self' data:` continuam).** O bundle padrão do Plotly 2.35.2 viola a CSP do Studio de três formas, todas contornadas em `figures.js`:
1. `Lib.addStyleRule` cria um `<style>` em tempo de execução (com um nó de texto vazio); o Chrome o bloqueia (`style-src-elem`, hash do texto vazio), `style.sheet` fica nulo e o carregamento lança `Cannot read properties of null (reading 'insertRule')`. Solução: `installStyleShim()` faz `document.getElementById('plotly.js-style-*')` devolver folhas construídas (`CSSStyleSheet` em `document.adoptedStyleSheets`), que não são estilo inline; `deleteRelatedStyleRule` limpa a folha.
2. O style-loader embutido (CSS dos mapas) injeta `<style>` ao carregar. Durante a avaliação do bundle, `document.createElement('style')` devolve um `<template>` inerte (restaurado em seguida). Efeito: o CSS de mapas é descartado; mapas não são usados.
3. `Plotly.toImage` em PNG carrega o SVG por URL `blob:`, que `img-src` bloqueia. Solução: exportar o SVG (`data:`) e rasterizar num canvas (acima).
`new Function`/`eval` do bundle só são alcançados por caminhos de WebGL e detecção de ambiente guardados por `try`/curto-circuito: nenhuma violação de `unsafe-eval` ocorreu nos traços usados. Verificado: zero eventos `securitypolicyviolation` e zero erros do console na página real (`scripts/lib/studio-figures-checks.mjs`). Estilos por atributo `style` (colorbar/heatmap/imagem) não são usados.

**Gráficos automáticos** (`figures-auto.js`): `bode(G)`/`margin(L)` (módulo em dB e fase em dois subplots, frequência logarítmica; `margin` acrescenta as linhas de 0 dB e -180° e as margens no título), `step`, `impulse`, `lsim`, `initial` (degraus em sistemas discretos), `nyquist` (ramo ω < 0 espelhado, na mesma cor, e o ponto -1), `nichols`, `pzmap` (x polos, o zeros), `rlocus` (ramos, polos e zeros), `freqz` (módulo e fase vs. frequência normalizada ×π) e `hist` (barras). Substituem a figura atual (equivale a `clf` antes) e deixam `hold` desligado; títulos e rótulos em inglês, como no MATLAB.

## Testes

| Arquivo | Cobertura |
| --- | --- |
| `tests/script-translate.test.mjs` | todas as construções, linhas de erro, persistência, declarações, segurança (casos maliciosos e nomes perigosos) |
| `tests/script-exec-conductor.test.mjs` | condutor com geradores escritos à mão e de ponta a ponta com o tradutor |
| `tests/script-exec-fast.test.mjs` | `Conductor.runFast` com módulos rápidos escritos à mão e o host do Fast Run (Worker novo, Stop, isolamento) |
| `tests/script-debug.test.mjs` | depuração: breakpoints (laço, if, recursão, função local, anônima, `callSync`), passos Into/Over/Out, pilha e variáveis por quadro, pilha de erro, breakpoint durante a pausa, Pause, Run Section/Selection, paridade e validador |
| `tests/script-security.test.mjs` | bateria adversarial: nomes e textos perigosos, poluição de protótipos, recursão, aninhamento, validador com ~190 módulos maliciosos e mutações; verifica que `Object.prototype`, `Array.prototype` e os globais ficam intactos |
| `tests/script-e2e-octave.test.mjs` | 27 scripts de ponta a ponta (tradutor + runtime) comparados com o GNU Octave 8.4, variável por variável (`scripts/build-e2e-refs.mjs`) |
| `tests/script-runtime-session.test.mjs`, `tests/script-runtime-handles.test.mjs` | funções de sessão e funções com handle |
| `tests/script-translate-fast.test.mjs` | modo rápido: 93 scripts nos dois modos (`tests/fixtures/script-fast-corpus.mjs`), forma do código, validador do modo rápido |
| `tests/script-differential.test.mjs` | critério da fase 4: 54 scripts e 200 scripts sorteados nos dois modos, com workspace final, saída explícita, publicações e erros idênticos |
| `tests/script-exec-fast.test.mjs` | condutor e host do modo rápido |
| `tests/script-fixed-size.test.mjs` | tamanho fixo no laço: ~80 scripts, enumeração de índices (0, negativos, não inteiros, NaN, Inf, complexos, matrizes vazias) e forma do código nos dois modos |
| `tests/script-copy-on-write.test.mjs`, `tests/script-types-analysis.test.mjs` | escrita sem cópia (semântica de valor) e análise de tipos (listas verificadas, casos de borda) |
| `tests/script-runtime-types.test.mjs` | requisito 2: o tipo do resultado depende só dos tipos das entradas ([tests/script-studio/types/README.md](../tests/script-studio/types/README.md)) |
| `tests/script-figures.test.mjs`, `tests/script-figures-ui.test.mjs` | figuras: comandos → especificação (hold, subplot, cores, escalas, legenda, decimação, limites, erros), paridade Run × Fast Run, mensagens `fig` do condutor, gráficos automáticos; especificação → Plotly (`figures-plot.js`), traduções e regras da CSP |
| `tests/script-studio-ui.test.mjs` | página experimental: traduções completas, CSP, nada inline; editor CodeMirror (realce, indentação, autocompletar, lint, letras gregas, frases traduzidas) |
| `tests/script-help-forms.test.mjs`, `tests/script-help-content.test.mjs`, `tests/script-help-page.test.mjs` | ajuda: formas de uso contra o registro, tutoriais executados nos dois modos com saída conferida, página e `help` |
| `scripts/check-script-studio-browser.mjs` | Chrome sem interface: Worker sob a CSP, `eval` bloqueado, capacidades neutralizadas, pausa/passo, Stop, persistência; o editor CodeMirror da página real (`lib/studio-editor-checks.mjs`) e o painel Figuras (`lib/studio-figures-checks.mjs`, `--only-figures`): SVG do Plotly no DOM em Run e Fast Run, zero violações de CSP, hover, datatip fixo por clique e Esc, zoom por caixa e restaurar, PNG, tema e idioma ([tests/browser/README.md](../tests/browser/README.md)) |

O teste no navegador é uma ferramenta de desenvolvimento (precisa do Chrome) e não faz parte do `npm test`. Firefox e Safari ainda não foram testados com o tradutor real.
