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

- `rt` é `{...runtime, ...support}`, congelado pelo Worker. O código só referencia `rt`, `env`, `io`, `main`, `args`, `nargout`, nomes `uf_*`, temporários `t<n>` e locais `v_*` (nomes convertidos para ASCII: letras, dígitos e `_` ficam; outros caracteres viram `_u` + 4 dígitos hexadecimais). O validador recusa qualquer outro identificador.
- `env` é o workspace do script: objeto sem protótipo (`Object.create(null)`), acessado só com colchetes e chave em JSON (`env["x"]`), preservado entre execuções.
- Antes de cada instrução, `yield (ln = <linha>)`. Cada gerador fica num `try/catch` que chama `rt.atLine(e, ln, função)`: o quadro mais interno define a linha do erro.
- Funções do registro: `rt.callFunction(nome, args, nargout, io)`; funções do usuário: `yield* uf_x(...)`; valores de função: `yield* rt.indexOrCall(...)`.
- Exibição e publicação seguem a seção 9: `io.display` sem `;`, `ans` para expressões, `io.publish` em `disp(x)`/`print(x)` no escopo do script. Uma variável sozinha (`x`) é exibida com o próprio nome e não altera `ans`, como no MATLAB.
- Declarações: `io.decls` guarda os registros de `decl.js`; toda atribuição a variável declarada passa por `rt.checkAssign`.

## Protocolo do Worker

Página → Worker: `run {source, format, lang, kind}` (`kind: 'script'` no Run do editor, que recomeça as declarações; `'command'` na linha de comando, que as mantém), `pause`, `step`, `continue`, `breakpoints {lines}`, `setFormat {format}`, `restore {snapshot}`.

Worker → página, com `seq` crescente: `out {text}` (em lotes de até ~50 ms ou 200 itens), `ws {vars, replace?}` (valores completos até 10⁶ elementos, senão resumo; `replace: true` substitui o painel depois de um Stop), `line {line}`, `paused {line}`, `error {error: {code, params, message, line, func}}`, `clc`, `cleared {names, all}`, `format {format}`, `snapshot {env, decls, skipped}`, `done {stats: {ms, statements, ok}}`. O host acrescenta `stopped` quando o usuário para a execução.

O Worker é criado a partir de um Blob mínimo que só importa `runtime-worker.js` por URL absoluta, para herdar a CSP da página (resultado da fase 0, seção 3). Antes de carregar código gerado, ele neutraliza `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel` e `Worker`. O único caminho de código dinâmico é o `import()` do Blob com o texto emitido pelo tradutor.

## Host

`createSession({workerUrl, onMessage, onLongRun})` → `{run, stop, pause, step, cont, setFormat, setBreakpoints, dispose}`. Stop encerra o Worker com `terminate()`, cria outro e restaura o último snapshot do workspace. Não há tempo máximo por padrão; `onLongRun` é chamado depois de 10 s (seção 4). O console guarda as últimas 10 000 linhas, com aviso traduzido quando há corte.

## Testes

| Arquivo | Cobertura |
| --- | --- |
| `tests/script-translate.test.mjs` | todas as construções, linhas de erro, persistência, declarações, segurança (casos maliciosos e nomes perigosos) |
| `tests/script-exec-conductor.test.mjs` | condutor com geradores escritos à mão e de ponta a ponta com o tradutor |
| `tests/script-runtime-env.test.mjs` | funções de ambiente e texto (`disp`, `print`, `fprintf`, `sprintf`, `num2str`...) |
| `tests/script-runtime-types.test.mjs` | requisito 2: o tipo do resultado depende só dos tipos das entradas |
| `tests/script-studio-ui.test.mjs` | página experimental: traduções completas, CSP, nada inline |
| `scripts/check-script-studio-browser.mjs` | Chrome sem interface: Worker sob a CSP, `eval` bloqueado, capacidades neutralizadas, pausa/passo, Stop, persistência ([tests/browser/README.md](../tests/browser/README.md)) |

O teste no navegador é uma ferramenta de desenvolvimento (precisa do Chrome) e não faz parte do `npm test`. Firefox e Safari ainda não foram testados com o tradutor real.
