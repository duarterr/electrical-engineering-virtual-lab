# Roadmap do EEVL

Planejamento incremental em 27/11/2026. Para contratos implementados consulte
[ARCHITECTURE.md](ARCHITECTURE.md) e [docs/API.md](docs/API.md). Propostas não são
funcionalidades prontas. Não criar módulos vazios nem implementar infraestrutura sem
consumidor ou testes. A [PR #27](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/27)
é uma proposta de linguagem em rascunho, ainda não integrada e que precisa ser
harmonizada com [docs/LANGUAGE.md](docs/LANGUAGE.md).

## Estado verificado

| Área | Disponível ou parcial | Pendente |
|---|---|---|
| Aplicativos e PWA | 17 aplicativos; cache sob demanda e botão offline por aplicativo | Validar caminhos dinâmicos e limites de armazenamento por aplicativo |
| Matemática | Matrizes, complexos, FFT/Bluestein, filtros, interpolação 1D/2D, quantização, solvers, otimização BFGS e ajuste de curvas; veja a API | Integração de ODE com eventos, sistemas híbridos e demais funções quando houver caso concreto |
| Cálculo em segundo plano | Workers próprios em circuitos e magnetostática | Gerenciador comum, fila, cancelamento, progresso e limites |
| Arquivos | JSON e recuperação local por aba na busca de mínimo e no fotovoltaico; Novo e arquivos recentes no fotovoltaico | Pasta opcional e múltiplos arquivos; adoção seletiva por aplicativo |
| Interface | Idiomas, temas, KaTeX, gráficos e componentes pontualmente compartilhados | Extrair controles repetidos de maneira gradual |
| Modelos e linguagem | Modelos puros em vários apps; parsers pontuais no SISO | Contrato comum, interpretador e motor genérico; proposta não executável |

## Ordem e divisão em pequenas PRs

1. **Arquivos e projetos:** JSON e recuperação explícita nos aplicativos de busca de mínimo e fotovoltaico; recentes e permissões no fotovoltaico; depois pasta opcional e
   múltiplos arquivos/ZIP, com migrações e testes. Evitar perda de dados e documentar
   que downloads não confirmam gravação. Não exigir pasta nem enviar dados ao GitHub.
2. **Workers:** inventariar protocolos existentes; extrair primeiro fila e cancelamento
   com um consumidor real; depois pool limitado, progresso e transferência de buffers.
   Cálculo sequencial não se torna automaticamente paralelo. Separar tempo virtual e real.
3. **Interface:** extrair controles de arquivos e progresso após validação do piloto;
   gradualmente campos numéricos, tabelas e gráficos comuns, com idiomas e temas.
4. **Benchmarks:** medições reproduzíveis de matrizes, integração, sistemas lineares,
   FFT e simulação; comparar precisão e desempenho com NumPy/SciPy e Numba quando
   possível. TypedArrays, reutilização de memória e workers conforme evidência;
   WebAssembly e WebGPU apenas para gargalos demonstrados e precisão adequada.
5. **Matemática:** avaliar ODE fixo/adaptativo, eventos, lookup tables, Jacobianas,
   transformações de coordenadas, quatérnions, Clarke/Park/Fortescue, por unidade e
   matrizes esparsas conforme aplicações reais. Documentar convenções e usar referências
   independentes; comparar contratos antes de extrair funções legadas do SISO.
6. **Modelos:** propor contrato independente do DOM para portas direcionais e físicas
   acausais, parâmetros, estados, unidades, dimensões, referenciais, eventos, versões e
   testes; validar com modelos existentes antes de criar registro ou motor universal.
7. **Diagramas:** especificar layout interno, símbolo externo e layout de instância;
   distinguir conexões de sinais e físicas, tipos, sistemas trifásicos, junções e temas.
   Protótipos pequenos primeiro, sem editor universal imediato.
8. **Visualização 3D:** infraestrutura independente do modelo e da linguagem; avaliar
   GLB/glTF, referenciais, quatérnions e sincronização. CesiumJS apenas quando houver
   uso georreferenciado concreto.
9. **Linguagem:** validar sintaxe proposta, parser/AST e representação intermediária
   tipada; sem `eval` ou `new Function`. A execução segue a proposta em
   [docs/SCRIPT-STUDIO.md](docs/SCRIPT-STUDIO.md): tradutor a partir de AST validada,
   JavaScript carregado num Worker por Blob URL, sob CSP. Já existem o lexer, o parser,
   a AST e o formatador de indentação (fase 1), o runtime de valores com o Function
   Registry (fase 2; a fase 6 está concluída (registry completo e referências do Octave 10.2.0
   das funções P2 geradas), exceto o caso `rlocus`, ainda sem referência; ver
   [docs/SCRIPT-RUNTIME.md](docs/SCRIPT-RUNTIME.md)), o tradutor do
   modo de depuração e a execução num Worker de sessão (fase 3,
   [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md), com página experimental fora do
   catálogo em `experiments/script-studio/`), o modo rápido básico (fase 4, mesma tradução
   sem instrumentação, verificada pelo corpus diferencial), a ajuda do Studio (página
   `help.html` e comando `help` na Command Window, gerados do registro de funções,
   com tutoriais e a seção sobre a linguagem; só o conteúdo em pt-BR) e a prova de
   conceito da fase 0. Um pacote de estatística e probabilidade (quantile, prctile, iqr,
   skewness, kurtosis, zscore, cov, corrcoef, histcounts, hist, erf/erfinv, normpdf/normcdf/norminv,
   gamma, beta, factorial, nchoosek, randperm e outras) está registrado e testado contra
   NumPy/SciPy e o Octave 10.2.0 (52 dos 56 casos `stat-*`; faltam `histcounts`, que o Octave não tem, e um caso de broadcasting em `norminv`).
   O desempenho com análise de tipos (fase 5) está parcialmente implementado: escalares nativos,
   laços nativos, escrita sem cópia e acesso direto de `A(i)`/`A(i,j)` em laços (meta de 20×
   atingida); faltam crescimento com capacidade reservada, avisos de desempenho e a especialização
   por tipo (ver "Pendente" em [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md)). As abas de arquivos (sessão no IndexedDB, abrir/salvar `.evls`/`.m`), o painel Problemas (erros de sintaxe e diagnósticos estáticos: crescimento em laço, nome indefinido, nome que esconde função, variável não usada) e o formatador de indentação (Ctrl+I) existem na página experimental; faltam o painel de desempenho e funções entre arquivos. A fase 7 está
   parcial: os gráficos estão feitos (painel Figuras com Plotly, `plot` e família, `histogram`, `errorbar`, `polarplot`, `yyaxis`, `fill`, `contour`/`contourf`, gráficos de controle e sinais,
   datatips, zoom e PNG; faltam 3-D (o Plotly 3-D usa WebGL, incompatível com a CSP sem `unsafe-eval`), handles, acesso por teclado aos pontos e Firefox/Safari) e o editor da página experimental já é o CodeMirror 6 (realce, autocompletar, ajuda sob o cursor e lint
   de sintaxe ao vivo; ver [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md)). A depuração (fase 8:
   breakpoints na margem, Step Into/Over/Out, Pause/Continue, pilha de chamadas, variáveis do quadro, seções `%%`,
   Run Section/Selection) está completa na página experimental, com testes do núcleo e verificação em Chrome (ver
   [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md)); não foi testada em Firefox/Safari, com leitor de tela nem com toque real.
10. **Motor e editor:** somente após contratos e consumidores comprovados; não prometer
    DAE universal a partir de solvers específicos.
11. **IA:** documentação, skills, APIs e validação determinística primeiro. Integrações
    futuras não podem exigir IA nem expor credenciais no repositório.

## Modo Apresentador (planejado)

- Suportar uso em aula com **dois monitores**: a janela do professor mantém o controle
  do aplicativo e uma segunda janela exibe uma apresentação limpa, somente para visualização.
- No Script Studio, espelhar em tempo real na apresentação o conteúdo do editor, cursor,
  seleção, digitação e rolagem, sem transferir o controle da interface para a tela apresentada.
- Implementar uma camada de anotações independente sobre a apresentação, sem acionar os
  controles do aplicativo subjacente.
- Ferramentas previstas: **Pointer, Pen, Highlight, Line, Arrow, Box e Text**. O gesto de
  arrastar depende da ferramenta ativa; `Esc` retorna ao Pointer. Atalhos previstos:
  `P` Pen, `H` Highlight, `L` Line, `A` Arrow, `B` Box, `T` Text, `Del` limpar e
  `Ctrl+Z` desfazer.
- **Box** usa sempre cantos arredondados e preenchimento transparente.
- A barra de ferramentas deve oferecer dois seletores de cor simples: um para
  **Pen/Line/Arrow/Box/Text** e outro para **Highlight**. Cada seletor usa uma paleta
  curta de cinco cores (amarelo, verde, azul-claro, rosa e vermelho), apresentada como
  círculos com destaque visual da cor selecionada, no estilo de ferramentas de anotação
  de navegadores. Highlight usa transparência; linhas e texto usam cores opacas.
- A comunicação entre janelas deve preservar a execução estática no navegador e pode usar
  mecanismos nativos como `window.open` e `BroadcastChannel`, com coordenadas normalizadas
  para manter as anotações consistentes entre diferentes tamanhos de tela.
- Antes da implementação, definir comportamento de foco, teclado, toque, reconexão da
  janela de apresentação, persistência ou descarte das anotações e testes em múltiplos
  navegadores. Esta seção descreve planejamento; o modo não deve ser anunciado como
  disponível até existir implementação e validação correspondentes.

## Dependências e riscos

- IndexedDB e permissões podem ser negados ou apagados pelo navegador; usar recuperação
  e exportação explícitas, sem assumir persistência. Testar versões e arquivos inválidos.
- O inventário offline cobre referências estáticas e as declaradas, não garante todas
  as dependências dinâmicas; testar o aplicativo completo sem rede.
- Pool, cancelamento, limites de memória e segurança de execução dependem dos protocolos
  dos workers e de um contrato de tarefas; não confundir cancelamento com interrupção
  segura do estado matemático.
- Interfaces de modelos e convenções numéricas precisam ser acordadas antes de sintaxe,
  netlist, símbolos ou persistência genéricos. Definir versões e migrações antes de
  compartilhar arquivos; layouts gráficos não alteram a matemática.
- PR #27 e a documentação conceitual atual divergem da proposta mais recente; rever antes
  de incorporar. Nada disso autoriza executar código arbitrário do usuário.
