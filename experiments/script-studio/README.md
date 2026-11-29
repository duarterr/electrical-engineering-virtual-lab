# Script Studio · interface experimental (fases 3 a 4; editor, gráficos e arquivos da fase 7)

Página experimental: console, workspace e editor para o Script Studio. **Não** está no catálogo (`data/simulators.json`), **não** tem link no site, **não** é guardada pelo service worker nem entra no manifesto offline. Para abrir: `npm start` e `http://localhost:8000/experiments/script-studio/` (Workers de módulo não funcionam em `file://`). O editor é o CodeMirror 6 (parte da fase 7; abas de arquivos e painel Problemas: ver "Arquivos" abaixo).

## Arquivos

| Arquivo | Função |
| --- | --- |
| `index.html` | Página com a CSP por `<meta>` (`default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; style-src 'self'; img-src 'self' data:`), sem script ou estilo inline |
| `app.js` | Interface; importa `createSession` de `assets/js/script/exec/host.js` e `formatDisp` do runtime; carrega `editor.js` por `import()` dinâmico e mantém o `<textarea>` de reserva |
| `editor.js` | Editor CodeMirror 6 (de `assets/vendor/codemirror/`) montado num ShadowRoot: tema, atalhos, autocompletar, ajuda sob o cursor, lint, linha atual/erro |
| `editor-language.js`, `editor-core.js`, `greek.js`, `editor-phrases.js` | Sem DOM, testados em Node: linguagem (realce e indentação, com as listas do lexer), autocompletar/palavra sob o cursor/diagnósticos, letras gregas, frases do CodeMirror em pt-BR e es |
| `studio.css` | Layout e componentes, reutilizando os tokens de `assets/css/main.css` (tema claro/escuro) |
| `locales.json` | Textos em pt-BR, en e es (chaves idênticas, conferidas por `tests/script-studio-ui.test.mjs`), inclusive os da ajuda |
| `help.html`, `help.js`, `help.css`, `help-core.js` | Página de ajuda (mesma CSP), aberta pelo botão `?` e por `help`; ver abaixo |
| `help-content/` | Textos de A linguagem e dos tutoriais (`language.js`, `tutorials.js`) e as saídas geradas (`outputs.json`) |

## O que a página faz

- Barra principal: Run (modo de depuração), Fast Run (Worker novo por execução, workspace vazio, sem linha atual/pausa/passo; a barra de status mostra "rápido"; durante a execução Run e Fast Run ficam desabilitados e Stop habilitado) e Stop; barra de status com modo, tempo, linha em execução, posição do cursor e estado. Passados 10 s (`onLongRun`) o estado vira "executando há X s" e o Stop fica destacado.
- Editor: CodeMirror 6 (ver "Editor" abaixo). Linha em execução e linha do erro de execução ficam marcadas na margem e na linha. Se o CodeMirror não carregar (import falhou ou o navegador não tem `adoptedStyleSheets`), a página volta ao `<textarea>` com margem de números (Tab insere 4 espaços, Esc e depois Tab move o foco) e avisa no console.
- Letras gregas: botão `α` (também na linha de comando; no editor insere no CodeMirror) abre a paleta de letras aceitas em nomes, `π` destacado como constante, dica "beta — \beta → Tab" no mouse, no foco e no toque longo. Digitar `\` + letras fora de textos e comentários (decidido com `tokenize` na linha atual) abre a lista de sugestões, com nomes do LaTeX e em português (`\alfa`, `\teta`, `\mi`, `\qui`...). Só Tab ou clique aceitam; Enter nunca (`A\b` + Enter continua `A\b`); Esc, espaço ou outro caractere fecham.
- Command Window: saída monospace com espaços preservados e rolagem automática; erros em estilo próprio com "linha N" (a linha de comando não mostra linha); formato `short`/`long`/`shortEng`/`longEng` (`session.setFormat`, e o comando `format("...")` aparece no console); Limpar (`clc` local); Copiar saída; linha `>>` com histórico (setas) que executa por `session.run(linha)` na mesma sessão.
- Workspace: tabela nome, valor resumido, tamanho e classe, atualizada pelas mensagens `ws` e esvaziada por `cleared`; é redesenhada ao mudar o formato.
- **Depuração:** barra com Run Section, Run Selection, Pausar, Continuar, Passo sobre/dentro/fora; margem de breakpoints (clique ou F12), linhas `%%` como seções, painel Depuração (pilha, variáveis do quadro, lista de breakpoints) e pilha do erro clicável no console. Atalhos: F5 Run/Continue, Shift+F5 Stop, F9 Run Selection, F10/F11/Shift+F11 passos, F12 breakpoint, Ctrl+Shift+Enter Run Section (Ctrl+Enter continua Run). Detalhes em [docs/SCRIPT-EXECUTION.md](../../docs/SCRIPT-EXECUTION.md#interface-da-depuração-página-experimental).
- **Celular = interface reduzida (sem depuração nem Run Selection).** Com o mesmo critério do layout compacto (`max-width: 820px`, `narrowMq` em `app.js`, `liteUi()`), ficam ocultos e fora da ordem de foco (`display:none`): Run Selection, Breakpoint, Limpar breakpoints, Depuração, o painel e a aba de Depuração e a barra Pausar/Continuar/Passos; a margem de breakpoints do CodeMirror é removida (sem clique para criar). Ficam Run, Fast Run, Run Section, Stop, α, Indentar, Ajuda, menu de arquivos e configurações. Decisões: (1) nenhum breakpoint é enviado ao host no celular, então a execução nunca pausa sem controles; os breakpoints da aba ficam guardados e na sessão e voltam a valer na tela larga; (2) ao mudar a largura (rotação, tablet) a interface e o envio acompanham (ao sair do celular reenvia o conjunto da aba ativa; ao entrar, uma pausa em curso é continuada); (3) F9, F10, F11 e F12 ficam inativos no celular (F5, Shift+F5 e Ctrl+Shift+Enter seguem); (4) erros com pilha continuam com links para a linha.
- Layout: em tela larga, editor ao centro, Command Window embaixo e workspace à direita; abaixo de 820 px, um painel por vez com navegação inferior (Editor, Console, Workspace) e ponto de aviso na aba escondida que mudou.
- Idioma: seletor próprio (PT-BR, EN, Español) que usa a mesma chave `eevl-language` do site; padrão pt-BR quando o navegador é português.

## Editor

O editor é o CodeMirror 6 vendorizado, montado num **ShadowRoot**: sob a CSP da página (`style-src 'self'`) o `style-mod` do CodeMirror só funciona com `adoptedStyleSheets`, então **a CSP não foi alterada**. O CSS da página não entra no shadow; o tema (`EditorView.theme`/`HighlightStyle`) usa as variáveis do site (`--paper`, `--ink`, `--soft`, `--line`, `--blue`...) e as do `studio.css` (`--s-*`, `--s-tok-*`), que atravessam o shadow: a troca claro/escuro (`data-theme` em `<html>`) muda as cores sem recriar o editor. Estilos globais (`main.css`) não valem lá dentro; foco visível, painel de busca e dicas são estilizados no tema.

- **Realce** (`editor-language.js`): modo `octave` do legacy-modes envolvido por um wrapper que reclassifica as palavras com as listas do lexer real (`KEYWORDS`, `DECL_TYPES`, `DECL_MODIFIER`): `int real complex bool char sys` e `varsize` só como declaração (início da instrução e seguidos de um nome; `real(x)` continua função), identificadores com letras gregas, `π` como constante, funções do registro, `endif`/`printf` (sintaxe do Octave) como erro.
- **Edição:** números de linha, desfazer/refazer, busca e substituição (Ctrl+F), seleção múltipla (Ctrl+D, Ctrl+clique, Alt+arrastar), fechamento de `([{"`, indentação por blocos (Enter depois de `if`/`for`/`while`/`function`/`switch` recua; digitar `end`/`else`/`case` volta). O formatador de indentação da fase 1 (`assets/js/script/format.js`) **não** é usado por esta página (nem antes: o textarea não o chamava); Ctrl+I e a reformatação ao rodar continuam pendentes.
- **Autocompletar:** funções do registro e seus nomes alternativos (detalhe = primeira forma de `help-forms.js`; ao lado, descrição e formas), palavras-chave, tipos de declaração, `π` e variáveis do workspace atual (com tamanho e classe). `\nome` abre as letras gregas; só Tab aceita (Enter nunca: `A\b` + Enter continua `A\b`); nas demais sugestões Enter e Tab aceitam. Ctrl+Espaço abre a lista.
- **Ajuda sob o cursor:** **F1** (ou o botão "Ajuda (F1)", para o toque, ou **Ctrl+Shift+clique**) mostra a descrição e as formas de uso da função sob o cursor, com o link `help.html#nome`; F1 de novo no mesmo nome abre a página; Esc fecha. (Ctrl+clique sozinho ficou com a seleção múltipla do CodeMirror.) O conteúdo vem de `help-core.js`, em pt-BR, com aviso nos outros idiomas.
- **Lint ao vivo:** erros de sintaxe do parser do Studio (linha e coluna certas), 500 ms depois de parar de digitar, como sublinhado, marcador na margem e dica; Ctrl+Shift+M abre a lista de diagnósticos. O texto da mensagem é o do console (pt-BR por enquanto); o resto (origem, contagem anunciada a leitores de tela, painel de busca, lista) segue o idioma da página. Só erros de sintaxe: erros de nome, tipo etc. continuam aparecendo ao executar.
- **Teclado:** Ctrl+Enter e F5 executam (Run); Tab insere 4 espaços (ou recua as linhas selecionadas), Shift+Tab desfaz o recuo; **Esc** fecha, nesta ordem, a ajuda, a lista de sugestões, a seleção múltipla, o painel de busca, a paleta de letras, e por fim **sai do editor** (o foco vai ao botão `α` da barra do editor; assim o teclado não fica preso). Os atalhos da depuração estão acima. O `aria-label` ("Código do script") e a dica de Tab/Esc/F1 (`aria-description`) ficam no conteúdo editável.
- **Offline:** a página ainda não está no catálogo, no manifesto offline nem no service worker. Quando entrar, listar `assets/vendor/codemirror` e `assets/js/script` em `offlineDependencies` (README do vendor).
- **Custo:** o `index.js` do vendor importa o CodeMirror inteiro (~210 KiB comprimidos); um ponto de entrada menor reduziria o download.

## Arquivos, abas, Problemas e formatador

- `files-core.js`, `files-store.js` (sem DOM, testados em Node): modelo de abas, nomes, UTF-8, sessão no IndexedDB (`eevl-script-studio`). `app.js` liga ao DOM; `editor.js` guarda um EditorState por aba.
- Comandos de arquivo: Novo, Abrir, Salvar, Salvar como, Renomear, Fechar (Indentar fica na barra do editor). Abas em `role=tablist` (setas, Home/End, Delete); `●` marca arquivo modificado. Sessão (textos, breakpoints, cursor, aba ativa) volta ao recarregar; sessão corrompida é avisada e preservada em `session-invalid`.
- Abrir `.evls`, `.evlm`, `.m`, `.txt` (UTF-8; File System Access ou `<input type=file>`); salvar `.evls` (padrão) ou `.m` (File System Access, ou download).
- Problemas: erros de sintaxe de todos os arquivos abertos; clicar leva à linha.
- Atalhos: Ctrl+S, Ctrl+Shift+S, Ctrl+O, Alt+N, Alt+W, Alt+PageUp/PageDown, Ctrl+I e Shift+Alt+F (formatar seleção ou arquivo, só indentação, um passo de desfazer). Detalhes e limites em docs/SCRIPT-EXECUTION.md ("Arquivos e abas").
- Verificação: `node scripts/check-script-studio-browser.mjs --only-files`.
- **Botões com ícones e celular (≤ 820 px):** todos os botões são ícones SVG inline (sprite no `index.html`, `currentColor`, sem fonte de ícones nem dependência), com nome acessível e dica traduzidos (texto visível só em Run e Fast Run no computador). No celular: uma linha de execução (Run, Fast Run, Run Section, Stop) e o menu de configurações (idioma); a barra do editor é uma linha só, com os comandos de arquivo no menu da pasta; a barra de status mostra problemas, cursor e estado; avisos como "Nada a realinhar." são toasts `aria-live` que somem sozinhos. Menus: `aria-haspopup`/`aria-expanded`, setas, Esc fecha e devolve o foco. Verificação: `node scripts/check-script-studio-browser.mjs --only-mobile`.

## Ajuda

- **Botão `?`** na barra da Command Window abre `help.html` em nova aba. **`help`** na linha de comando faz o mesmo; **`help nome`** (ou `help("nome")`) mostra no console a descrição, as formas de uso e o link `help.html#nome`, e nome inexistente sugere nomes parecidos. `help` é tratado só pela página: em scripts, `help sin` dá erro de sintaxe de comando e `help("sin")` função não definida.
- **`help.html`** é montada no navegador a partir do Function Registry (228 funções hoje) e de `assets/js/script/runtime/help-forms.js`: barra lateral com busca (nome, descrição e formas; sem acentos) e categorias, menu recolhível em tela estreita, âncora por função (`help.html#sin`), formas de uso em blocos com botão de copiar, links para funções relacionadas, a seção **A linguagem** (princípios, diferenças em relação ao Octave/MATLAB, tipos e declarações) e **tutoriais** com a saída real do runtime.
- **Idiomas:** interface em pt-BR, en e es; o conteúdo (descrições, formas de uso, tutoriais, linguagem) só em pt-BR por enquanto, com aviso nos outros idiomas.
- **Manutenção:** função nova no registro faz `tests/script-help-forms.test.mjs` falhar até ganhar formas em `help-forms.js` (proposital); exemplos novos pedem `node scripts/build-help-outputs.mjs`.

## Acessibilidade

Tudo é operável pelo teclado, com foco visível (contorno de 3 px, também no editor); alvos de toque de pelo menos 44 px em tela estreita; cores dos tokens do site (claro e escuro); painéis com `role="tabpanel"`, lista de sugestões com `aria-activedescendant`; dicas também em `aria-label`.

## Pendências e limites

- Depende de `assets/js/script/exec/host.js` e `runtime-worker.js` (e do tradutor, que o Worker importa) para executar de verdade.
- Figuras: painel Figuras (Plotly, SVG) com zoom, datatips por hover e clique (Esc remove) e exportação PNG, em `figures.js`, `figures-plot.js`, `figures.css` e `figures-locales.json`; ver docs/SCRIPT-EXECUTION.md. Não está no inventário offline enquanto o Studio não entrar no catálogo (Plotly, `figures*` e `plotly-LICENSE` precisarão constar em `offlineDependencies`).
- Funções de outros arquivos abertos não são visíveis na execução (v1); o painel Problemas só traz erros de sintaxe (sem avisos da análise de tipos: falta um canal de diagnósticos no tradutor).
- Verificado em Chrome sem interface (`node scripts/check-script-studio-browser.mjs`); não testado em Firefox/Safari, com leitor de tela nem com toque real. A mensagem de erro do lint e do console está só em pt-BR.
