# Ponto de operação DC não linear com diodos

Módulo compartilhado de 04/12/2026 em `assets/js/circuits/`, sobre a
[fundação linear](LINEAR-SPICE.md) e a [biblioteca esparsa](SPARSE-LINEAR.md).
Resolve o ponto DC de netlists com R/L/V/I e diodos de junção. Não é um
simulador SPICE completo. Implementação nativa a partir de equações de livro-texto
(registro em [REUSE-AUDIT.md](REUSE-AUDIT.md)); nenhum código de terceiros foi
copiado. Plano: [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md). API: [API.md](API.md).

## Cartões suportados

- Elementos lineares R, C, L, V, I como em LINEAR-SPICE.md.
- `Dnome anodo catodo modelo`: exatamente quatro campos.
- `.model nome D(IS=.. N=..)`: somente tipo D e somente os parâmetros IS e N
  (padrões IS=1e-14 A, N=1). Parâmetros repetidos ou desconhecidos são rejeitados.
  Nomes de modelo não diferenciam maiúsculas de minúsculas.
- Continuações com `+` valem para D e `.model`. Cartões após `.end` são rejeitados.
- O único nó de terra é `"0"`. `gnd` e `GND` são nós comuns, sem tratamento especial.
- Nomes de elementos iniciados por `R__` (sem distinguir caixa) são reservados
  e rejeitados com `NETLIST_RESERVED_NAME` e `lineNumber`.

## Modelo

Shockley com condutância mínima em paralelo: `i(v) = Is (exp(v/(n Vt)) - 1) + gmin v`,
Vt = 0,025852 V fixo (sem temperatura). Para v/(n Vt) > 80 o exponencial é
substituído pela continuação linear de primeira ordem, mantendo i e g finitos.

## Algoritmo

Newton-Raphson amortecido sobre o sistema MNA. A parte linear é montada uma vez;
cada diodo é linearizado (`g`, `Ieq`) e estampado a cada iteração. O padrão esparso
é fixo: diodos entram na montagem como resistores substitutos `R__nome` de 1 ohm, cuja
contribuição é removida dos valores, e a refatoração numérica reutiliza a análise
simbólica.

- Convergência (a partir da 2ª iteração e sem limitação ativa):
  `|dx| <= tol + reltol |x|`, com tol = vntol para tensões e abstol para correntes
  de ramo. Padrões: reltol 1e-3, vntol 1e-6, abstol 1e-12, gmin 1e-12, maxIter 100.
- Limitador logarítmico de tensão de junção (conceito de Nagel, 1975) com
  `Vcrit = n Vt ln(n Vt / (sqrt(2) Is))`. Iteração limitada nunca conta como convergida.
- `gminStepping` (opcional): derivação nó-terra 1e-2 até 1e-12 e 0, com partida a quente.
- `sourceStepping` (opcional): fontes independentes escaladas de 0 a 1 em passo adaptativo.
  Ambos só atuam se o Newton direto falhar.
- Razões de saída: `converged`, `max-iterations`, `singular`, `non-finite`.

## Validação estrutural

Antes do Newton, `solveLinearDC` do texto com substitutos verifica ilhas
flutuantes e laços ideais de V/L; diodos contam como arestas condutivas. Erros
carregam `code` e, quando aplicável, `lineNumber`.

## Verificação

Referência independente de Lambert W (erro relativo <= 1e-9) para diodo+resistor,
KCL, balanço de potência e comparação com o resolvedor linear. A comparação
externa com ngspice (`scripts/validation/ngspice_compare.py`) está pendente: ngspice
não estava disponível. ngspice serve apenas como referência externa, nunca é
incorporado. Evidência: `docs/validation/benchmarks/nonlinear-dc-evidence.json`.

## MOSFET nível 1 e `.model` genérico

`.model <nome> NMOS|PMOS(LEVEL VTO KP LAMBDA)` e cartões `M<nome> d g s b <modelo> [W= L=]`
(`assets/js/circuits/mosfet-model.js`, `nonlinear-netlist.js`, `nonlinear-dc.js`).
Equações de livro-texto de Shichman–Hodges (nenhum código ou tabela do ngspice foi
portado): β = KP·W/L; corte, triodo e saturação com (1 + λ·vds) mantido também no
triodo; modo reverso simétrico (dreno e fonte trocam de papel); PMOS por espelhamento
(VTO do PMOS é negativo). Sem efeito de corpo (o terminal b é aceito e ignorado na
solução, `GAMMA` é rejeitado) e sem capacitâncias; gmin padrão 1e-12 desloca as
comparações analíticas em ~1e-8. Estampa de Newton: gm e gds com corrente equivalente
`ieq = id − gm·vgs − gds·vds`; o padrão de esparsidade é fixo graças a cartões
substitutos (`R__<nome> d s 1` no lugar do M e `G__<nome> d s g s 1` anexado), de modo
que a verificação estrutural e a fatoração simbólica reaproveitada continuam valendo;
os prefixos `R__` e `G__` são reservados. Validação analítica em
`tests/mosfet-level1.test.mjs`: fonte comum (triodo, 5v²−41v+5=0), PMOS no lado alto,
diodo-MOS (Vgs = VTO + √(2I/β)), inversor CMOS e dispositivo invertido.

## Limitações

Sem temperatura; sem Rs, Cj, TT ou ruptura reversa; sem BJT/JFET/IGBT, nem fontes
comportamentais; sem AC nem transiente de dispositivos não lineares; sem
modelos de fabricantes, `.include`, `.lib` ou `.subckt`. Não há alegação de
compatibilidade SPICE integral. Os módulos são armazenados quando visitados e ainda
não pertencem ao manifesto offline de nenhum aplicativo.
