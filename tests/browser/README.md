# Verificação em navegador do Script Studio (execução)

Ferramenta de desenvolvimento; **não faz parte de `npm test`**. Verifica, num Chrome real e sob a
CSP da seção 3 de [docs/SCRIPT-STUDIO.md](../../docs/SCRIPT-STUDIO.md), a camada de execução
(`assets/js/script/exec/`): Worker de módulo criado por Blob bootstrap, `eval` bloqueado,
capacidades neutralizadas, ordem das mensagens, Pause/Step/Continue, Stop com restauração do
workspace, persistência da sessão e limite de 10 000 linhas do console. Os testes 18 a 25 cobrem o Fast Run (Worker novo por execução, Stop de laço síncrono, isolamento do workspace de depuração, erro com linha, `eval`/capacidades no Worker rápido); 23 a 25 usam o tradutor real e ficam `SKIP` enquanto `translate(source, {mode: 'fast'})` devolver `unsupportedMode`.

## Como executar

```text
node scripts/check-script-studio-browser.mjs
```

Requisitos: Node 22 (usa `WebSocket` e `fetch` globais) e Chrome/Chromium em `/usr/bin/google-chrome`
(ou `CHROME=/caminho/do/chrome`). O script sobe um servidor estático em `127.0.0.1` (porta livre),
abre `tests/browser/script-exec.html` num Chrome headless com `--remote-debugging-port`, lê os
resultados pelo Chrome DevTools Protocol (`window.__scriptExec`) e imprime `PASS`, `FAIL` ou `SKIP`
por teste. O código de saída é 1 se houver `FAIL`.

Para abrir a página manualmente: `npm start` e `http://localhost:8000/tests/browser/script-exec.html`
(sem o verificador, os módulos de teste `//js:` não são aceitos; ver abaixo).

## Como os testes alimentam o Worker

Os testes de segurança e de controle precisam de código gerado que o tradutor jamais emitiria
(`eval`, `fetch`, laços controlados por tempo). Por isso o servidor do verificador serve, **sem gravar
nada no repositório**, um adaptador no lugar de `assets/js/script/translate/translate.js`: fontes que
começam com `//js:` são devolvidas como o texto do módulo gerado; qualquer outro fonte vai ao
tradutor real (servido como `translate.real.js`). Se `translate.js` ou `support.js` ainda não existem,
o servidor fornece stubs mínimos e os testes com scripts reais (10 a 12) aparecem como `SKIP`.
O restante (Worker, runtime, conductor, host, CSP) é o código real de produção.

## CodeMirror 6 vendorizado

`node scripts/check-codemirror-browser.mjs` abre `tests/browser/codemirror.html` (mesma CSP do Studio) num
Chrome headless e verifica o editor vendorizado em `assets/vendor/codemirror/` (destaque Octave, undo/redo,
busca, lint, autocompletar, ausência de eval) e as violações de CSP, em modo ShadowRoot (sem violações) e em
modo document (o `style-mod` injeta `<style>`, bloqueado por `style-src 'self'`; ver o README do vendor).
Também fora de `npm test`.
