# Script Studio — estado do trabalho (30/11/2026)

Registro de passagem de trabalho. As regras continuam em [AGENTS.md](../AGENTS.md), [SCRIPT-STUDIO.md](SCRIPT-STUDIO.md) (proposta e decisões), [SCRIPT-EXECUTION.md](SCRIPT-EXECUTION.md) (execução, interface, figuras, depuração, diagnósticos) e [SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md) (funções). Este arquivo só resume onde paramos.

**main em `bf3bf64`** (merge da PR #67). Página experimental publicada pelo GitHub Pages:
<https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/script-studio/> (ajuda em `help.html`).

## O que foi entregue (PRs mescladas em 28–30/11/2026)

| PR | Conteúdo |
| --- | --- |
| #42–#45 | Fase 3 (tradutor, Worker, CSP), correções do core e runtime, fase 4 (Fast Run). Limite de tempo do sweep de tipos virou diagnóstico (falhava só no CI) |
| #46 | Fase 5 (parcial): análise de tipos, escalares e laços nativos, escrita sem cópia, tamanho fixo no laço (meta de 20× atingida: ~37×) |
| #47 | Página de ajuda `help.html` (busca, categorias, formas de uso com botão copiar, "A linguagem", tutoriais com saída gerada pelo runtime), comando `help` e botão de ajuda |
| #48 | Fase 6: `fminbnd`, `unique`, `xcorr`, `freqz`, `nyquist`/`nichols`/`pzmap`/`rlocus` (dados), referências do Octave 10.2.0 por caso |
| #49 | CodeMirror 6 vendorizado sem npm (`assets/vendor/codemirror/`, script `scripts/vendor-codemirror.mjs`) |
| #50 | Estatística e probabilidade (30 funções), validadas contra o Octave 10.2.0 e NumPy/SciPy |
| #51 | Editor CodeMirror integrado (ShadowRoot, sem mudar a CSP): realce, autocompletar, ajuda sob o cursor, lint ao vivo |
| #52 | Fase 8, núcleo da depuração: breakpoints, Step Into/Over/Out, pilha, Run Section/Selection |
| #53 | Gráficos com Plotly (SVG), painel Figuras, gráficos automáticos de controle/sinais sem saída |
| #54 | Fase 8, interface da depuração (margem de breakpoints, barra, painel com pilha e variáveis) |
| #55 | Abas de arquivos, persistência em IndexedDB, abrir/salvar `.evls`/`.m`, painel Problemas, formatador (Ctrl+I) |
| #56–#60 | Celular: ícones, interface reduzida (sem depuração nem Run Selection), uma única linha de botões; ícones de Run Selection e Fast Run (play + raio) |
| #61 | Figuras: grade, modo datatip, remover datatips, ampliar, abrir em nova janela (`figure-window.html`, BroadcastChannel) |
| #62–#63 | Layout de computador: pasta à esquerda (recolhível, botões na vertical quando recolhida), editor + Command Window no centro, Workspace/Figuras à direita, divisórias arrastáveis, lista "Fonte" (4 tamanhos), execução na barra do editor, π para letras gregas, `#app-strip` reservado para mini aplicativos |
| #64 | Tipo `int`: faixa exata ±(2⁵³−1) com erro, exibição inteira, "int" no Workspace, `idivide` (referências do Octave; o `idivide 'fix'` do Octave 10.2 diverge do MATLAB e não é usado como referência) |
| #65 | Mensagens (runtime, lint, console) e conteúdo da ajuda em en/es, marcados como "tradução automática, não revisada"; correção: Pause pedido antes de o condutor começar era ignorado |
| #66 | Diagnósticos estáticos no painel Problemas: `growInLoop`, `undefinedBeforeUse`, `shadowsFunction`, `unusedVariable` |
| #67 | Gráficos: `histogram`, `errorbar`, `polarplot`/`polar`, `yyaxis`, `fill`, `contour`/`contourf` |

## Pendências conhecidas

**Para sair do estado experimental**
- Catálogo do site e modo offline (service worker / `offlineDependencies`): CodeMirror, Plotly, `assets/js/script` e os arquivos `figure-*`/`help*` ainda não estão no inventário offline.
- Testes em Firefox, Safari (confirmar a CSP com Worker por Blob), celular real e leitor de tela. Só o Chrome sem interface foi usado.
- Revisão humana das traduções en/es do conteúdo da ajuda e das mensagens (hoje marcadas como não revisadas). As mensagens do core numérico (`assets/js/core`) continuam em pt-BR.

**Técnicas (não bloqueiam o uso)**
- Fase 5: crescimento com capacidade reservada (muda o contrato do tipo matriz), painel de desempenho, especialização de funções por tipo (§6.2).
- Diagnóstico `intDivision` (a análise de tipos não sabe se um quociente é inteiro).
- Linguagem: tipo `string`, arrays N-D, tipos inteiros do MATLAB (`int8`…`uint64`), (a sintaxe de comando `hold on` foi implementada em 30/11/2026).
- Gráficos 3-D (renderizador SVG próprio, sem `unsafe-eval`): sem iluminação, `surfc`, `contour3`, `waterfall`, `trisurf`; oclusão aproximada pelo algoritmo do pintor; `surf`/`mesh` acima de 200×200 faces são subamostrados (aviso); 200×200 leva cerca de 0,2-0,3 s por quadro completo (arrasto usa LOD); parula aproximada; em figuras mistas os eixos 2-D não têm datatip fixo por clique. Gráficos 2-D: sem handles de figura, `histogram` usa a regra de Scott em vez do 'auto' do MATLAB, `contourf` só com níveis equidistantes, `errorbar` só vetores. Janela nova e PNG não foram testados com os tipos de #67.
- `p2-rlocus-roots-k5`: o `rlocus` do pacote control do Octave 10.2 falha; sem referência.
- Casos `stat-histcounts-*` e `stat-norminv-broadcast` sem referência (`histcounts` não existe no Octave 10.2; o `norminv` do Octave não faz broadcasting).
- O checador de navegador completo, de uma vez, pode passar de 30 min em máquina lenta; rode por partes: `node scripts/check-script-studio-browser.mjs --only-editor` (inclui depuração), `--only-figures`, `--only-files`, `--only-mobile`, `--only-layout`, `--only-i18n`, e sem flag para a parte de execução.
- Um tutorial (funções) usa a variável `area`, que esconde a função `area` e gera um aviso `shadowsFunction`.

## Ideias combinadas com o autor (não iniciadas)

- **Servidor MCP local** (preferido à integração de IA no navegador): servidor Node no repositório, distribuído como extensão `.mcpb` para o Claude Desktop (sem instalar Node) e por `npx` para outros clientes MCP; ferramentas para ler/gravar scripts, verificar sintaxe, executar com o runtime do Studio, consultar a ajuda; ponte opcional por WebSocket em `localhost` com a página aberta. Login em assinatura de IA por site de terceiros não é permitido; WebMCP ainda é experimental.
- **Mini aplicativos** na faixa central da barra superior (`#app-strip`, hoje vazio e oculto), como no MATLAB.

## Como gerar referências do Octave

No Windows do autor (Octave 10.2.0 com os pacotes signal, control e statistics):
`node scripts/build-octave-refs.mjs --only-missing --octave "C:\Program Files\GNU Octave\Octave-10.2.0\mingw64\bin\octave-cli.exe"`.
As referências P1 vieram do Octave 8.4.0 e não devem ser regeneradas (o 10.2 é menos preciso em `log(1+1e-9i)`); cada resultado novo grava a sua versão. Detalhes em [tests/script-studio/octave/README.md](../tests/script-studio/octave/README.md).
