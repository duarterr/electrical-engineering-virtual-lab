# EEVL Script Studio — Tradutor e execução (fase 3)

**Estado: em desenvolvimento.** Este documento descreve o tradutor do modo de depuração (*Run*), o condutor, o Worker de sessão e o host da fase 3, e a página experimental que os usa. O modo rápido (*Fast Run*) é a fase 4. O Script Studio não está no catálogo nem no site; a página fica em `experiments/script-studio/`. As regras da linguagem estão em [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (seções 3, 4, 5, 6, 6.1, 8 e 9), a gramática em [SCRIPT-GRAMMAR.md](SCRIPT-GRAMMAR.md) e o runtime em [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md).

## Arquivos

| Arquivo | Conteúdo |
| --- | --- |
| `assets/js/script/translate/translate.js` | `translate(fonte, {mode: 'debug', knownVariables, name, validate})` → `{ok, code, errors, sections, functions}`; erros de sintaxe e de compilação são devolvidos, nunca lançados |
| `assets/js/script/translate/resolve.js` | Resolução estática de nomes (variável, função local, registro), escopos, `end`, erros de compilação |
| `assets/js/script/translate/codegen-debug.js` | Gera o módulo do modo de depuração |
| `assets/js/script/translate/support.js` | Auxiliares do código gerado (`rt.atLine`, `rt.forValues`, `rt.indexOrCall`, funções anônimas, `switch`, verificação de chamadas e do bloco `arguments`) |
| `assets/js/script/translate/validate.js` | Validador de segurança do JavaScript emitido (seção 10) |
| `assets/js/script/exec/conductor.js` | Condutor: consome o gerador, linha atual, pausa/passo, lotes de saída, objeto `io`, erros |
| `assets/js/script/exec/runtime-worker.js` | Worker de sessão: traduz, carrega o módulo emitido por Blob URL, neutraliza capacidades, mantém o workspace |
| `assets/js/script/exec/host.js` | API da página: `createSession` |
| `experiments/script-studio/` | Página experimental: editor simples, Command Window, workspace, botão `α` |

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
- Valores de função (`@sin`, `@minhaFuncao`, `@(x) x.^2`): `{type: 'function', name, text, call, callSync}`. `call` é gerador (permite passo a passo); `callSync` roda até o fim e é usado por `ode45`, `ode23`, `fzero`, `integral` e `fminsearch`. Funções anônimas capturam por valor as variáveis usadas no momento da criação.
- Exibição e publicação seguem a seção 9: `io.display` sem `;`, `ans` para expressões, `io.publish` em `disp(x)`/`print(x)` no escopo do script. Uma variável sozinha (`x`) é exibida com o próprio nome e não altera `ans`, como no MATLAB. **Só as variáveis exibidas são publicadas no painel do workspace** (decisão do autor): o `;` serve também para não encher o painel com variáveis auxiliares que não precisam ser acompanhadas. Todas continuam no workspace da sessão: a linha de comando, a execução seguinte e `who` enxergam todas.
- Declarações: `io.decls` guarda os registros de `decl.js`; toda atribuição a variável declarada passa por `rt.checkAssign`.

## Protocolo do Worker

Página → Worker: `run {source, format, lang, kind}` (`kind: 'script'` no Run do editor, que recomeça as declarações; `'command'` na linha de comando, que as mantém), `pause`, `step`, `continue`, `breakpoints {lines}`, `setFormat {format}`, `restore {snapshot}`.

Worker → página, com `seq` crescente: `out {text}` (em lotes de até ~50 ms ou 200 itens), `ws {vars, replace?}` (valores completos até 10⁶ elementos, senão resumo; `replace: true` substitui o painel depois de um Stop), `line {line}`, `paused {line}`, `error {error: {code, params, message, line, func}}`, `clc`, `cleared {names, all}`, `format {format}`, `snapshot {env, decls, skipped}`, `done {stats: {ms, statements, ok}}`. O host acrescenta `stopped` quando o usuário para a execução.

No início de cada execução o condutor instala os canais do runtime: `setOutputSink` (texto de `fprintf`, `disp`, `toc`...), `setWarningSink` (avisos chegam como `out` com `kind: 'warning'` e prefixo traduzido: "Aviso: ", "Warning: ", "Advertencia: "), `setSession` (ganchos de `format`, `clc`, `clear`, `who`) e chama `resetWarningState()`. Erros de `error`/`assert` (`userError`) mostram exatamente o texto do usuário.

**Limites (seção 4, revisão de segurança):** o texto do console é limitado a 4 MB por execução (o resto é descartado com aviso traduzido) e a página guarda no máximo 10 000 linhas e 2 MB de texto; largura e precisão de campos de `sprintf`/`fprintf`/`num2str` vão até 10 000; o snapshot do workspace guarda até 2,5·10⁷ elementos (≈ 200 MB) e omite as variáveis que passarem disso (`skipped`); o validador do código emitido também roda no Worker. A estimativa de memória total de 500 MB da seção 4 ainda não existe (o navegador não informa a memória de um Worker; só há o limite de 10⁷ elementos por matriz).

O Worker é criado a partir de um Blob mínimo que só importa `runtime-worker.js` por URL absoluta, para herdar a CSP da página (resultado da fase 0, seção 3). Antes de carregar código gerado, ele neutraliza `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, `MessageChannel`, `Worker`, `SharedWorker`, `FileReaderSync`, `WebAssembly`, `postMessage` (o condutor guarda a sua cópia antes) e `navigator.storage`, `navigator.locks` e `navigator.gpu`. O único caminho de código dinâmico é o `import()` do Blob com o texto emitido pelo tradutor.

## Host

`createSession({workerUrl, onMessage, onLongRun})` → `{run, stop, pause, step, cont, setFormat, setBreakpoints, dispose}`. Stop encerra o Worker com `terminate()`, cria outro e restaura o último snapshot do workspace. Não há tempo máximo por padrão; `onLongRun` é chamado depois de 10 s (seção 4). O console guarda as últimas 10 000 linhas, com aviso traduzido quando há corte.

## Código gerado (modo rápido, fase 4)

`translate(fonte, {mode: 'fast'})` (`codegen-fast.js`, subclasse do gerador da depuração) emite `export function main(rt, env, io)` e `function uf_x(rt, io, nargout, args)` comuns, sem `yield`: as variáveis do script são locais `v_*`, copiadas para `env` num `finally` (o workspace final é observável mesmo depois de um erro); `ln = N;` antes de cada instrução e o mesmo `try/catch` com `rt.atLine`, de modo que o código e a linha de um erro são os mesmos da depuração (requisito 1); sem exibição implícita (`ans` continua atribuído); `disp(x)`/`print(x)` de variável publicam como na depuração; declarações idênticas (`io.decls`, `rt.checkAssign`). Valores de função usam versões síncronas (`userHandleSync`, `makeAnonSync`, `indexOrCallSync`) com a mesma forma `{type: 'function', call, callSync}`. O validador tem regras próprias para o modo rápido (só `function main`, `function uf_*` e `function (` anônima como argumento; nada de `yield` nem `function*`) e a lista `EMITTED_RT_FAST`. Nomes do script que colidem depois da conversão para ASCII (`ω` e `_u03C9`) são `nameCollision` nos dois modos.

**`clear` e `who`:** precisam do workspace real. Se o programa menciona `clear` ou `who` em qualquer lugar (instrução, função do usuário, função anônima ou handle `@clear`/`@who`), o modo rápido guarda as variáveis do script em `env["x"]`, como o modo de depuração (fica um pouco mais lento, mas o resultado é idêntico). Sem essas menções, as variáveis são locais `v_x`. A fase 5 pode refinar isso com a análise de variáveis.

**Recursão:** limite fixo de **500 chamadas aninhadas** de funções do usuário nos dois modos (o `RecursionLimit` padrão do MATLAB), contado em `checkCall`/`outputs` de support.js. Antes o limite dependia da pilha nativa do navegador, que é menor no modo rápido; agora os dois modos param no mesmo ponto com `recursionTooDeep` e a linha da chamada. Se a pilha nativa estourar antes (funções anônimas recursivas, por exemplo), `atLine` também traduz o estouro para `recursionTooDeep` (sem usar expressão regular, que falha na borda da pilha).

**Gerador aleatório:** cada Run do editor (nos dois modos) recomeça na semente 0, de modo que `rand`/`randn` dão a mesma sequência em Run e Fast Run. A linha de comando continua a sequência da sessão; `rng(s)` muda a semente normalmente.

**`format` no Fast Run:** o Fast Run roda num Worker novo, mas a mudança de `format` é enviada à página (mensagem `format`) e passa a valer para a sessão de depuração e a linha de comando, como se o comando tivesse sido digitado. Decisão provisória, a confirmar pelo autor.

A velocidade ainda é a das operações genéricas (`rt.plus`, `rt.forValues`): um laço escalar de 10⁶ iterações leva ~100 ms no modo rápido e ~240 ms no de depuração (Node). O caminho rápido nativo com análise de tipos é a fase 5.

## Execução no modo rápido (Fast Run)

`session.run(source, {mode: 'fast', format, lang})` cria um Worker NOVO por execução (mesmo Blob bootstrap); o Worker de depuração e o seu workspace não são tocados e cada Fast Run começa com workspace vazio (docs/SCRIPT-STUDIO.md, seção 4 e decisão 2). Só uma execução por vez (`run` devolve `false` se houver outra). Stop = `terminate()` do Worker rápido (sem restore, sem criar outro Worker) e a UI recebe `stopped`; no fim normal o host encerra o Worker depois do `done`.

Página → Worker: `run {mode: 'fast', source, format, lang}`. O Worker traduz com `mode: 'fast'` (sem `knownVariables`), carrega o módulo por Blob `import()`, instala os mesmos canais do runtime que a depuração (`setOutputSink`, `setWarningSink`, `resetWarningState`, `setSession`) e chama `main(rt, env, io)` de forma SÍNCRONA (`Conductor.runFast`): sem `yield`, `line`, pausa nem passo. A saída (`out`) e as variáveis publicadas (`ws`) saem em lotes por tempo (~50 ms, avaliados a cada `io.write`/`io.publish`, e acima de 200 itens), porque `postMessage` de um Worker ocupado é entregue mesmo durante o laço. Um laço que não escreve nada só entrega o que ficou pendente no fim ou na próxima escrita. Ao terminar: `out`, `ws` (só o que foi publicado explicitamente por `io.publish`/`disp`; as demais variáveis ficam em `env` mas não vão ao painel), `error` (mesma forma e mesmo código/linha da depuração) e `done {stats: {ms, statements: 0, ok}}`. Não há `snapshot`: o workspace do modo rápido não volta à sessão de depuração. `format` mudado por um Fast Run é repassado ao Worker de depuração (só o formato numérico). Falha ao carregar o Worker rápido vira `error workerFailed` + `done`.

Na página experimental, Fast Run chama `run(source, {mode: 'fast'})`; enquanto roda, Run e Fast Run ficam desabilitados e Stop habilitado, e a barra de status mostra o modo ("rápido" / "fast" / "rápido"). O painel de workspace é esvaziado no início e mostra o que o Fast Run publicar; o Run seguinte volta ao workspace da depuração (`session.restoreWorkspace()`). Se `translate` devolver `unsupportedMode`, o erro aparece como qualquer erro de tradução.

## Ajuda (help.html e comando help)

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

## Testes

| Arquivo | Cobertura |
| --- | --- |
| `tests/script-translate.test.mjs` | todas as construções, linhas de erro, persistência, declarações, segurança (casos maliciosos e nomes perigosos) |
| `tests/script-exec-conductor.test.mjs` | condutor com geradores escritos à mão e de ponta a ponta com o tradutor |
| `tests/script-exec-fast.test.mjs` | `Conductor.runFast` com módulos rápidos escritos à mão e o host do Fast Run (Worker novo, Stop, isolamento) |
| `tests/script-security.test.mjs` | bateria adversarial: nomes e textos perigosos, poluição de protótipos, recursão, aninhamento, validador com ~190 módulos maliciosos e mutações; verifica que `Object.prototype`, `Array.prototype` e os globais ficam intactos |
| `tests/script-e2e-octave.test.mjs` | 27 scripts de ponta a ponta (tradutor + runtime) comparados com o GNU Octave 8.4, variável por variável (`scripts/build-e2e-refs.mjs`) |
| `tests/script-runtime-session.test.mjs`, `tests/script-runtime-handles.test.mjs` | funções de sessão e funções com handle |
| `tests/script-translate-fast.test.mjs` | modo rápido: 93 scripts nos dois modos (`tests/fixtures/script-fast-corpus.mjs`), forma do código, validador do modo rápido |
| `tests/script-differential.test.mjs` | critério da fase 4: 54 scripts e 200 scripts sorteados nos dois modos, com workspace final, saída explícita, publicações e erros idênticos |
| `tests/script-exec-fast.test.mjs` | condutor e host do modo rápido |
| `tests/script-runtime-types.test.mjs` | requisito 2: o tipo do resultado depende só dos tipos das entradas ([tests/script-studio/types/README.md](../tests/script-studio/types/README.md)) |
| `tests/script-studio-ui.test.mjs` | página experimental: traduções completas, CSP, nada inline |
| `tests/script-help-forms.test.mjs`, `tests/script-help-content.test.mjs`, `tests/script-help-page.test.mjs` | ajuda: formas de uso contra o registro, tutoriais executados nos dois modos com saída conferida, página e `help` |
| `scripts/check-script-studio-browser.mjs` | Chrome sem interface: Worker sob a CSP, `eval` bloqueado, capacidades neutralizadas, pausa/passo, Stop, persistência ([tests/browser/README.md](../tests/browser/README.md)) |

O teste no navegador é uma ferramenta de desenvolvimento (precisa do Chrome) e não faz parte do `npm test`. Firefox e Safari ainda não foram testados com o tradutor real.
