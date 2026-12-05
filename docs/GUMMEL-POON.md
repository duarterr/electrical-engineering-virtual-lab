# Gummel–Poon nível 1: subconjunto DC

O BJT Gummel–Poon implementado em `assets/js/circuits/bjt-model.js` acrescenta
efeito Early e alta injeção ao modelo nativo Ebers–Moll. Este documento descreve
somente o subconjunto estático usado no ponto de operação e na varredura DC; não
declara compatibilidade integral com SPICE.

## Parâmetros e seleção

O modelo aceita `IS`, `BF`, `BR`, `VAF`, `VAR`, `IKF` e `IKR`, além dos campos
de carga legados `CJE`, `VJE`, `MJE`, `CJC`, `VJC`, `MJC`, `TF` e `TR`. Os campos
de carga podem aparecer num cartão de modelo GP, mas não participam da solução
DC; AC e transiente para GP são rejeitados com `BJT_GP_DC_ONLY`, e o cálculo de
cargas GP não está implementado.

`VAF`, `VAR`, `IKF` e `IKR` usam zero como valor padrão e como sinal de efeito
desativado. Cada parâmetro não nulo deve ser finito e positivo. Assim, com os
quatro em zero, o avaliador segue exatamente o caminho Ebers–Moll já existente,
inclusive suas correntes, derivadas, condutância `gmin` e continuação do
exponencial. No parser de netlists, os padrões existentes de `IS`, `BF` e `BR`
continuam `1e-16 A`, `100` e `1`; o campo `IS` pré-existente do componente no
editor tem padrão `1e-14 A`.

No netlist, `.model nome NPN|PNP(LEVEL=1 ...)` seleciona GP. Se `LEVEL` estiver
ausente, qualquer um dos quatro parâmetros GP positivo também seleciona o
subconjunto GP; sem ambos, o modelo continua Ebers–Moll. Níveis diferentes de 1
são rejeitados. No editor, o menu nativo de modelo do BJT oferece Ebers–Moll e
Gummel–Poon (DC), com parâmetros específicos de cada escolha. O caminho de
validação rejeita parâmetros GP ativos quando o modelo está explicitamente
Ebers–Moll. As traduções do menu e dos parâmetros estão disponíveis em pt-BR, en
e es.

## Equações DC

Convenções para NPN: `vbe = Vb − Ve`, `vbc = Vb − Vc`, correntes terminais
positivas entrando no dispositivo e `ie = −(ic + ib)`. Para PNP, o avaliador
espelha as duas tensões e as correntes; os mesmos parâmetros se aplicam.

Com `Vt` fixo em `0,025852 V`, defina as correntes de junção existentes
`If = Is (exp(vbe/Vt) − 1)` e `Ir = Is (exp(vbc/Vt) − 1)`. Os termos de carga
normalizada são

\[
D = 1 - \frac{v_{bc}}{V_{AF}} - \frac{v_{be}}{V_{AR}},
\qquad
q_1 = D^{-1},
\]

onde cada termo de Early é omitido quando seu parâmetro é zero, e

\[
q_2 = \frac{I_f}{I_{KF}} + \frac{I_r}{I_{KR}},
\qquad
q_b = \frac{q_1}{2}\left(1 + \sqrt{1 + 4q_2}\right).
\]

Termos de `q2` também são omitidos quando a corrente de joelho correspondente
é zero. A corrente de transporte é `Ict = (If − Ir)/qb`. As correntes terminais
para o subconjunto implementado são

\[
i_c = I_{ct} - \frac{I_r}{BR} - g_{min}v_{bc},
\qquad
i_b = \frac{I_f}{BF} + \frac{I_r}{BR} + g_{min}(v_{be}+v_{bc}),
\qquad
i_e = -(i_c+i_b).
\]

Assim, a corrente de base continua com os termos ideais Ebers–Moll; este recorte
não inclui recombinação adicional. As derivadas de `ic` e `ib` em relação a
`vbe` e `vbc` são avaliadas analiticamente e compõem a Jacobiana estampada pelo
Newton no MNA. Para explicitar a derivação da parte GP, escreva
`h = qb/q1 = (1 + sqrt(1 + 4q2))/2` e `u = 1/qb = D/h`. Então
`dh/dv = (dq2/dv)/sqrt(1+4q2)` e
`du/dv = ((dD/dv) − u(dh/dv))/h`; as derivadas de `q2` usam as condutâncias
das junções já calculadas. Para PNP, a convenção de espelhamento resulta nas
mesmas derivadas de corrente em relação às tensões externas.

As equações de normalização e sinais GP usados aqui estão documentados no
[guia oficial do Xyce 7.6](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=241).
O artigo original de [Gummel e Poon, “An Integral Charge Control Model of
Bipolar Transistors” (1970)](https://onlinelibrary.wiley.com/doi/10.1002/j.1538-7305.1970.tb01803.x)
descreve a formulação integral de controle de carga. O relatório Berkeley de
[Nagel e Pederson, SPICE (1973)](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1973/ERL-m-382.pdf#page=8)
documenta o uso do modelo GP no SPICE; não é o artigo original de Gummel e Poon.
A implementação EEVL foi escrita nativamente a partir das equações publicadas;
nenhuma implementação externa de modelo BJT foi consultada ou copiada.

## Domínio numérico e limites

O cálculo GP exige `D > 0` e `1 + 4q2 > 0`, ambos finitos. Fora desse domínio,
`bjtEval` sinaliza `BJT_GP_DOMAIN`; o Newton limita seus passos para permanecer
no domínio e também informa falha se não conseguir. A fronteira `D = 0` e o
radicando não positivo não são regularizados nem extrapolados. O exponencial de
cada junção mantém a continuação linear já usada pelo modelo de diodo para
argumentos acima de `DIODE_MAX_EXPONENT`.

A análise GP disponível é ponto de operação, incluindo o ponto usado como base
da varredura DC `.dc`. AC e transiente são rejeitados com `BJT_GP_DC_ONLY`, mesmo
quando os parâmetros numéricos estão zerados mas o modelo GP foi selecionado
explicitamente. Campos de capacitância legados podem ser lidos como metadados,
mas não alteram o DC GP; os campos correspondentes ficam ocultos no editor para
essa seleção. `bjtCharges` também rejeita GP com `BJT_GP_DC_ONLY`.

Não estão incluídos `NF`/`NR`, fuga por recombinação `ISE`/`ISC`, resistências
série internas, dependência térmica, área, capacitâncias GP, cargas dinâmicas,
efeito de substrato ou níveis superiores. O modelo usa `Vt` fixo e o `gmin` do
solver como nos caminhos Ebers–Moll existentes.

## Reuso, proveniência e validação

O equivalente interno anterior era Ebers–Moll; não havia termo de carga `q1/q2`.
O candidato BJT do `spice-ts` fixado em
`21159f75ea841530c8cdcaf64e5a98a844d79d47` não foi lido nem incorporado. A
licença, dependências e proveniência por arquivo desse modelo externo não foram
verificadas; a licença MIT da raiz do upstream não é evidência suficiente para
esse arquivo. Ver [REUSE-AUDIT.md](REUSE-AUDIT.md).

O relatório de comparação reproduzível com o Xyce está em
[benchmarks/xyce-gummel-poon/results.md](validation/benchmarks/xyce-gummel-poon/results.md),
com dados brutos comprimidos e manifesto de hashes no mesmo diretório. Os nove
casos do Node/Xyce e os nove casos de Chromium atendem às tolerâncias analíticas,
KCL e resíduos definidas no protocolo. A comparação se limita aos parâmetros,
polarizações, sinais e domínio descritos naquele registro; não demonstra
equivalência completa de modelos nem cobre temperatura, fugas, resistências ou
cargas dinâmicas.
