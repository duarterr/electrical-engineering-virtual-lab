# Roadmap do EEVL

Planejamento incremental; estado revisto em 03/12/2026. Para contratos implementados consulte
[ARCHITECTURE.md](ARCHITECTURE.md) e [docs/API.md](docs/API.md). Propostas não são
funcionalidades prontas. Não criar módulos vazios nem implementar infraestrutura sem
consumidor ou testes. A [PR #27](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/27)
é uma proposta de linguagem em rascunho, ainda não integrada e que precisa ser
harmonizada com [docs/LANGUAGE.md](docs/LANGUAGE.md).

## Estado verificado

| Área | Disponível ou parcial | Pendente |
|---|---|---|
| Aplicativos e PWA | 18 aplicativos; cache sob demanda e botão offline por aplicativo | Validar caminhos dinâmicos e limites de armazenamento por aplicativo |
| Matemática | Matrizes, complexos, FFT/Bluestein, filtros, interpolação 1D/2D, quantização, solvers, ODE45 (Dormand–Prince 5(4)), ODE23 (Bogacki–Shampine 3(2)), otimização BFGS e ajuste de curvas; veja a API | Detecção/localização de eventos e integração híbrida; outras funções conforme casos concretos |
| Cálculo em segundo plano | Workers próprios em circuitos e magnetostática | Gerenciador comum, fila, cancelamento, progresso e limites |
| Arquivos | JSON e recuperação local na busca de mínimo e no fotovoltaico; o fotovoltaico tem Novo e recentes; o Script Studio experimental tem abas, sessão IndexedDB, abrir/salvar arquivos e pasta para leitura/gravação de dados | Adoção de projetos e pastas em outros aplicativos, formatos/migrações compartilhados e ZIP/múltiplos arquivos conforme necessidade |
| Interface | Idiomas, temas, KaTeX, gráficos e componentes pontualmente compartilhados | Extrair controles repetidos de maneira gradual |
| Modelos e linguagem | Modelos puros em vários apps; o Script Studio experimental implementa parser/AST, tradutor, runtime, depuração e funções matemáticas próprias; parsers de campos no SISO | Contrato compartilhado de modelos, netlists e motor genérico de simulação; a proposta de [LANGUAGE.md](docs/LANGUAGE.md) não é executável |

## Ordem e divisão em pequenas PRs

1. **Arquivos e projetos:** JSON e recuperação explícita já existem na busca de mínimo e no fotovoltaico; recentes/permissões no fotovoltaico e abas/sessão/arquivos/pasta de dados no Script Studio experimental. Avaliar adoção por outros apps e formatos/migrações compartilhados; ZIP e múltiplos arquivos continuam opções futuras, com testes. Evitar perda de dados e documentar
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
5. **Matemática:** ODE45 e ODE23 já existem no core e no runtime do Studio; avaliar detecção/localização de eventos e sistemas híbridos. Avaliar lookup tables, Jacobianas,
   transformações de coordenadas, quatérnions, Clarke/Park/Fortescue, por unidade e
   matrizes esparsas conforme aplicações reais. Documentar convenções e usar referências
   independentes; comparar contratos antes de extrair funções legadas do SISO.
6. **Modelos:** propor contrato independente do DOM para portas direcionais e físicas
   acausais, parâmetros, estados, unidades, dimensões, referenciais, eventos, versões e
   testes; validar com modelos existentes antes de criar registro ou motor universal.
7. **Diagramas:** especificar layout interno, símbolo externo e layout de instância;
   distinguir conexões de sinais e físicas, tipos, sistemas trifásicos, junções e temas.
   Protótipos pequenos primeiro, sem editor universal imediato.
8. **Visualização 3D:** gráficos 3-D SVG já existem no Script Studio; continua futura a visualização de modelos físicos GLB/glTF, independente do modelo e da linguagem. Avaliar referenciais, quatérnions e sincronização; CesiumJS apenas para uso georreferenciado concreto.
9. **Linguagem:** o Script Studio experimental já possui lexer/parser/AST, tradutor para execução em Worker, modos Run/Fast Run, Function Registry, ajuda, editor CodeMirror, arquivos, diagnósticos, figuras 2-D/3-D e depuração. Continua experimental e disponível no catálogo, com preparo offline sob demanda. Consulte [docs/SCRIPT-GRAMMAR.md](docs/SCRIPT-GRAMMAR.md) para sintaxe implementada, [docs/SCRIPT-RUNTIME.md](docs/SCRIPT-RUNTIME.md) para funções e evidências e [docs/SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md) para editor/execução e pendências. Não confundir esse subconjunto com MATLAB/Octave completo nem com a proposta de netlist/modelagem em [docs/LANGUAGE.md](docs/LANGUAGE.md). Pendências e verificações de navegador devem permanecer descritas nos documentos de estado do Studio, evitando duplicar aqui inventários que envelhecem rapidamente.
10. **Motor e editor:** somente após contratos e consumidores comprovados; não prometer
    DAE universal a partir de solvers específicos.
11. **IA:** documentação, skills, APIs e validação determinística primeiro. Integrações
    futuras não podem exigir IA nem expor credenciais no repositório.

## Modo Apresentador (planejado)

Detalhamento para revisão em [docs/PRESENTER-MODE.md](docs/PRESENTER-MODE.md):
escopo inicial, composição, anotações, foco/atalhos, sincronização, reconexão e
entregas com critérios de aceitação. O Script Studio tem uma implementação
experimental com espelho completo e anotações presas à tela como transparência.
Ensaios físicos em dois monitores e a validação completa em aula continuam pendentes.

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
