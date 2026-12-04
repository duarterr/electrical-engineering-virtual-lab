# Contrato de auditoria de reaproveitamento

Complementa [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md) e AGENTS.md. Não constitui auditoria concluída nem autorização de incorporação.

## Registro por candidato

Cada auditoria registra uma linha por capacidade comparável, com identificador estável, área, responsável, estado, módulo EEVL (caminho, função e commit), candidato externo (repositório, commit imutável, caminho e função), licença e evidência por arquivo, dependências transitivas, contrato de entrada/saída, diferenças semânticas, consumidores existentes, riscos, testes propostos, evidências e recomendação. Use “não verificado” quando faltar evidência; não confunda ausência de equivalente com ausência de pesquisa.

Estados: inventariado, em auditoria, bloqueado, elegível para benchmark, benchmark concluído, decisão revisada. Elegibilidade exige licença e fechamento de dependências verificados para o subconjunto em questão. A licença raiz não basta para arquivos de terceiros. Não copiar candidatos bloqueados para o produto.

## Frentes independentes

| ID | Escopo | Referências iniciais |
|---|---|---|
| LIC | Licenças e dependências | upstream fixado, manifests, avisos, imports transitivos |
| LIN | Álgebra linear real/complexa | core/matrix.js, cmatrix.js, complex.js; spice-ts solver |
| NUM | Não linear, integração, eventos | core/solvers.js, ode.js, numeric.js; spice-ts analysis |
| SPICE | Parser, MNA, dispositivos, análises | spice-ts core; modelos e linguagem EEVL |
| GEO | Geometria e layout | schematic/geometry.js, layout.js, vendor spice-ts |
| ROUTE | Roteamento e topologia | schematic/routing.js, connectivity.js, MST vendor |
| UI | Símbolos, renderização, interação | schematic/render.js, vendor symbols e serviços UI existentes |
| SHARED | Serviços e redundâncias | arquivos, workers, gráficos, apresentador, anotações |
| REVIEW | Consolidação | resultados das demais frentes |

Os caminhos do core e schematic são relativos a assets/js/. Os caminhos são pontos de partida, não inventários exaustivos. Cada frente pode trabalhar independentemente em relatório próprio; REVIEW resolve sobreposições e dependências antes de qualquer migração.

## Contrato de casos e resultados

Identificar caso, versão, semente, dados de entrada, unidades, dimensões, configuração, referência independente ou invariante, tolerâncias e métricas previamente definidas. Registrar implementação/commit, ambiente (runtime, navegador, SO, hardware), número de aquecimentos e amostras, tempos brutos em ms, mediana/p95, falhas e motivo, métricas de qualidade, custo de adaptação e limitações. Separar preparação, execução e apresentação. Resultados ausentes não são zero; falhas não são descartadas da contagem.

Para matemática, registrar erro absoluto/relativo, resíduo e convergência conforme contrato. Para diagramas, validar topologia antes de comparar qualidade e tempo; registrar fios ausentes, conexões indevidas, colisões, cruzamentos, comprimento, curvas e evidências visuais. Não exigir igualdade pixel a pixel entre layouts válidos distintos. Não comparar capacidades incompatíveis como se fossem equivalentes.

## Consolidação e gates

1. Inventário e elegibilidade legal/técnica.
2. Casos e critérios revisados antes de medir.
3. Testes determinísticos e benchmarks separados; sem limiar absoluto de tempo em CI compartilhada.
4. Decisão documentada: manter, adaptar/incorporar, especializar ou rejeitar; justificar trade-offs e dependências.
5. Regressão de consumidores, proveniência e publicação estática antes de migrar.

Não criar um segundo núcleo matemático ou gráfico por conveniência. Manter implementações especializadas quando contratos diferirem. Preservar vendor e preferir adaptadores. Nenhum benchmark foi executado nesta entrega documental.
