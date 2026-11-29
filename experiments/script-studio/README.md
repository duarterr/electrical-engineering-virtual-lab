# Script Studio · interface mínima da fase 3 (experimental)

Página experimental: console, workspace e editor simples para o Script Studio. **Não** está no catálogo (`data/simulators.json`), **não** tem link no site, **não** é guardada pelo service worker nem entra no manifesto offline. Para abrir: `npm start` e `http://localhost:8000/experiments/script-studio/` (Workers de módulo não funcionam em `file://`). O editor completo com CodeMirror 6 é a fase 7.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `index.html` | Página com a CSP por `<meta>` (`default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; style-src 'self'; img-src 'self' data:`), sem script ou estilo inline |
| `app.js` | Interface; importa `createSession` de `assets/js/script/exec/host.js`, `tokenize` do lexer e `formatDisp` do runtime |
| `studio.css` | Layout e componentes, reutilizando os tokens de `assets/css/main.css` (tema claro/escuro) |
| `locales.json` | Textos em pt-BR, en e es (chaves idênticas, conferidas por `tests/script-studio-ui.test.mjs`), inclusive os da ajuda |
| `help.html`, `help.js`, `help.css`, `help-core.js` | Página de ajuda (mesma CSP), aberta pelo botão `?` e por `help`; ver abaixo |
| `help-content/` | Textos de A linguagem e dos tutoriais (`language.js`, `tutorials.js`) e as saídas geradas (`outputs.json`) |

## O que a página faz

- Barra principal: Run (modo de depuração), Fast Run (Worker novo por execução, workspace vazio, sem linha atual/pausa/passo; a barra de status mostra "rápido"; durante a execução Run e Fast Run ficam desabilitados e Stop habilitado) e Stop; barra de status com modo, tempo, linha em execução, posição do cursor e estado. Passados 10 s (`onLongRun`) o estado vira "executando há X s" e o Stop fica destacado.
- Editor: `<textarea>` sem quebra de linha, com margem de números sincronizada; linha em execução e linha do erro marcadas na margem. Tab insere 4 espaços (Esc e depois Tab move o foco) e Ctrl+Enter executa.
- Letras gregas: botão `α` (também na linha de comando) abre a paleta de letras aceitas em nomes, `π` destacado como constante, dica "beta — \beta → Tab" no mouse, no foco e no toque longo. Digitar `\` + letras fora de textos e comentários (decidido com `tokenize` na linha atual) abre a lista de sugestões, com nomes do LaTeX e em português (`\alfa`, `\teta`, `\mi`, `\qui`...). Só Tab ou clique aceitam; Enter nunca (`A\b` + Enter continua `A\b`); Esc, espaço ou outro caractere fecham.
- Command Window: saída monospace com espaços preservados e rolagem automática; erros em estilo próprio com "linha N" (a linha de comando não mostra linha); formato `short`/`long`/`shortEng`/`longEng` (`session.setFormat`, e o comando `format("...")` aparece no console); Limpar (`clc` local); Copiar saída; linha `>>` com histórico (setas) que executa por `session.run(linha)` na mesma sessão.
- Workspace: tabela nome, valor resumido, tamanho e classe, atualizada pelas mensagens `ws` e esvaziada por `cleared`; é redesenhada ao mudar o formato.
- Layout: em tela larga, editor ao centro, Command Window embaixo e workspace à direita; abaixo de 820 px, um painel por vez com navegação inferior (Editor, Console, Workspace) e ponto de aviso na aba escondida que mudou.
- Idioma: seletor próprio (PT-BR, EN, Español) que usa a mesma chave `eevl-language` do site; padrão pt-BR quando o navegador é português.

## Ajuda

- **Botão `?`** na barra da Command Window abre `help.html` em nova aba. **`help`** na linha de comando faz o mesmo; **`help nome`** (ou `help("nome")`) mostra no console a descrição, as formas de uso e o link `help.html#nome`, e nome inexistente sugere nomes parecidos. `help` é tratado só pela página: em scripts, `help sin` dá erro de sintaxe de comando e `help("sin")` função não definida.
- **`help.html`** é montada no navegador a partir do Function Registry (228 funções hoje) e de `assets/js/script/runtime/help-forms.js`: barra lateral com busca (nome, descrição e formas; sem acentos) e categorias, menu recolhível em tela estreita, âncora por função (`help.html#sin`), formas de uso em blocos com botão de copiar, links para funções relacionadas, a seção **A linguagem** (princípios, diferenças em relação ao Octave/MATLAB, tipos e declarações) e **tutoriais** com a saída real do runtime.
- **Idiomas:** interface em pt-BR, en e es; o conteúdo (descrições, formas de uso, tutoriais, linguagem) só em pt-BR por enquanto, com aviso nos outros idiomas.
- **Manutenção:** função nova no registro faz `tests/script-help-forms.test.mjs` falhar até ganhar formas em `help-forms.js` (proposital); exemplos novos pedem `node scripts/build-help-outputs.mjs`.

## Acessibilidade

Tudo é operável pelo teclado, com foco visível (contorno de 3 px); alvos de toque de pelo menos 44 px em tela estreita; cores dos tokens do site (claro e escuro); painéis com `role="tabpanel"`, lista de sugestões com `aria-activedescendant`; dicas também em `aria-label`.

## Pendências e limites

- Depende de `assets/js/script/exec/host.js` e `runtime-worker.js` (e do tradutor, que o Worker importa) para executar de verdade.
- Sem Pause/Step/Continue, breakpoints, figuras, abas de arquivos, nem Run Selection (fases seguintes).
