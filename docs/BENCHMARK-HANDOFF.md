# Continuidade — simulador analógico e auditoria de benchmarks

Status em 2026-12-04. Ler AGENTS.md, ARCHITECTURE.md, CONTRIBUTING.md, ROADMAP e docs/ANALOG-SPICE-PLAN.md antes de implementar.

## Entregas
- PR #132: infraestrutura gráfica compartilhada e código MIT vendorizado.
- PR #133: plano de reaproveitamento SPICE.
- PR #134: contrato de auditoria (confirmar presença de docs/REUSE-AUDIT.md na main).
- PR #135: runner compartilhado, harness Node/Chromium e integração inicial Script Studio.
- PR #136: casos, métricas, referências e agregação; merge confirmado em 8d7ace28aca01ff4ddb11df3e524d8fbf7d0de64. Três workflows do HEAD cc155b3 passaram, incluindo npm test e smoke Chromium.

## Próxima tarefa imediata
Validar o sistema de benchmarks com uma comparação REAL entre EEVL msolve (assets/js/core/matrix.js) e spice-ts solveLU, antes de distribuir auditorias. Ainda não há medições verificadas entre esses dois algoritmos. Não usar números ilustrativos como evidência.
Upstream spicets/spice-ts, revisão 21159f75ea841530c8cdcaf64e5a98a844d79d47. Arquivos packages/core/src/solver/lu-solver.ts, sparse-matrix.ts, csc-matrix.ts, sparse-solver.ts, gilbert-peierls.ts e dependências transitivas. Auditar licenças por arquivo e dependência antes de copiar; excluir BSIM4 ECL, fixtures de licença incompatível e ngspice WASM. Compilar TS de forma reproduzível em ambiente de desenvolvimento, sem exigir build do portal publicado. Se necessário executar piloto em GitHub Actions com código upstream fixado e artefatos JSON/Markdown, sem incorporar solver ao runtime ainda.

Usar scripts/benchmarks/runner.mjs, cases.mjs, metrics.mjs, references.mjs e aggregate.mjs. Casos linearCase (n 10,50,100,250,500; densidades 0.01,0.1,1; seed fixo), conditionedCase (cond 1,1e3,1e6 em casos separados), sparseCase e mnaCase. Densidade é probabilística e scaleRatio não é condição. Começar com subconjunto pequeno para validar adaptadores. Cinco warmups e 30 amostras para comparação completa. Mesma entrada e tolerância explícita; solução conhecida e erro backward; registrar falhas e ambiente, mediana/p95, memória quando disponível. Separar conversão/assembly, análise estrutural, fatoração e solve. solveLU recebe SparseMatrix e Float64Array; solver.solve modifica RHS, portanto copiar a entrada. Comparar cenário independente e cenário com padrão fixo (analyzePattern uma vez, factorize a cada mudança de valores). Não comparar reutilização com trabalho diferente sem declarar. Não selecionar vencedor antes dos resultados. Verificar que smoke Script Studio executa casos não vazios e que seletor de rótulos SVG encontra elementos reais.

## Depois do piloto
Frentes independentes: licenciamento; álgebra linear; métodos numéricos; parser/MNA/dispositivos SPICE; geometria; roteamento; renderização. Compartilhar contratos e casos, evitar duplicação, comparar precisão e desempenho antes de consolidar. Motor analógico primeiro, importação de modelos via gerenciador compartilhado, sem backend. Multiporta ainda não suportado pelo layout elétrico. Adaptadores SciPy/Octave são iniciais.

## Visão futura (não implementar agora)
SPICE como referência para caracterização automatizada DC/AC/transitória de modelos de fabricantes e identificação/otimização de modelos reduzidos (LUT, equações, espaço de estados, modelos médios/híbridos). Preservar região de validade, erros, proveniência e direitos de redistribuição. Interface programática independente da UI. Investigar redução exata de variáveis algébricas e transformação DAE índice 1 em ODE aumentada: zdot = -solve(g_z, g_x f + g_u udot + K g). Monitorar deriva, balanço energético, condicionamento, rigidez, eventos e reinicialização; comparar com Newton convencional. Erros limitados podem ser tratados como perturbações para projeto de controle, mas não presumir robustez ou equivalência. Não alterar prioridade atual do SPICE analógico.
