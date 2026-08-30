# Cartão de Ponto — Apuração de Jornada, Hora Noturna e Horas Extras

Software de apuração de jornada que reproduz um cartão de ponto mensal e decompõe as horas
em **trabalhadas**, **diurnas normais**, **noturnas normais**, **extras totais**,
**extras diurnas** e **extras noturnas**, convertendo o resultado em valores.

Roda inteiramente no navegador. Sem servidor, sem instalação, sem dependência externa,
sem envio de dados para lugar nenhum — os arquivos abertos e digitados não saem da máquina.

---

## Como usar

**Distribuição (um arquivo só):** entregue `dist/cartao-de-ponto.html`. O comprador abre
com dois cliques, em qualquer navegador, inclusive sem internet.

**Desenvolvimento:** abra `index.html`. Os fontes ficam separados em
`assets/css/app.css`, `assets/js/nucleo.js` e `assets/js/app.js`.

```bash
node testes/nucleo.teste.js   # 72 verificações do motor de cálculo
node build.js                 # gera dist/cartao-de-ponto.html
```

---

## O que o programa faz

### Cabeçalho de parâmetros

| Parâmetro | Observação |
|---|---|
| Identificação | Empregador, empregado e função — vão para a impressão e para o CSV |
| Mês e ano | Competência do controle |
| Fechamento | Do dia 01 ao último dia, ou fechamento em outro dia (20, 25…). Fechando no dia 20, o período vai de 21 do mês anterior a 20 do mês escolhido |
| Tipo de trabalho | Urbano · rural lavoura · rural pecuária · personalizado |
| Horário noturno | Início e fim, preenchidos pelo tipo escolhido e editáveis |
| Hora noturna reduzida | Liga ou desliga a hora de 52 min 30 s |
| Prorrogação noturna | Súmulas 60, II e 376 do TST |
| Tolerância | Art. 58, §1º da CLT — até 10 min por dia |
| Limite diário | Um campo por dia da semana, de domingo a sábado, mais feriados |
| Limite semanal | Acompanha a soma dos limites diários ou é fixado à parte |
| Remuneração | Salário, divisor, adicional de hora extra, adicional em domingo e feriado, adicional noturno, DSR e FGTS |

### Cartão de ponto

Uma linha por dia do período, com data, dia da semana, marcador de feriado, **quatro colunas
de horário** (entrada e saída do 1º turno, entrada e saída do 2º) e as colunas apuradas.
Quem trabalha em turno único preenche apenas o 1º turno.

Saída menor que a entrada significa virada de dia: das 22h às 5h é lido como jornada única.

**Digitação.** Só números: `2200` vira `22:00` sozinho e o cursor pula para o campo seguinte,
de modo que uma jornada inteira sai em dezesseis toques, sem tocar na tecla de dois-pontos.
O apagar funciona: com dois dígitos o campo guarda `22`, nunca `22:`.

**Colunas de intervalo.** São duas. *Concedido* é o tempo entre a saída do 1º turno e a
entrada do 2º, que não conta como tempo trabalhado. *Suprimido* é a diferença para o intervalo
devido, e é essa que interessa à folha: é o período que se indeniza com acréscimo de 50%.

O intervalo devido sai do tempo efetivamente trabalhado no dia (CLT, art. 71):

| Jornada | Intervalo devido |
|---|---|
| até 4 horas | nenhum |
| acima de 4 até 6 horas | 15 minutos |
| acima de 6 horas | 1 hora (máximo de 2) |

Trabalhando das 8h às 12h e das 12h20 às 17h, o devido é 1 hora, o concedido é 20 minutos e a
coluna apura **40 minutos suprimidos**. Intervalo acima de 2 horas gera aviso próprio, porque
só vale por acordo escrito ou norma coletiva.

**Trabalho direto, sem intervalo.** Duas formas, e as duas chegam ao mesmo resultado: lançar a
jornada inteira em um único turno — tanto faz o 1º ou o 2º — ou repetir o horário na saída e no
retorno, 22:00 às 01:00 e 01:00 às 05:00. Nos dois casos o concedido é zero e a supressão é
integral.

### Preenchimento em lote

**Jornada padrão por dia da semana.** Um quadro com oito linhas — domingo a sábado, mais uma
para feriados. Digita-se uma vez o horário de cada dia e o botão **Aplicar ao período** o
espalha pelo mês inteiro. Atende a jornada britânica e as que dela se aproximam, em que o
horário muda de um dia da semana para o outro mas se repete todo mês.

Os dias marcados como feriado recebem a linha **Feriado**, não a do dia da semana em que
caíram: a sexta-feira santa não pega o horário das sextas. Dia deixado em branco no quadro é
tratado como folga e fica sem marcação. A opção **Preservar dias já preenchidos** evita que a
aplicação apague ajustes manuais já feitos no cartão.

**Copiar para o dia seguinte.** A seta ⇩ ao final de cada linha repete a jornada daquele dia
no dia seguinte. Para uma jornada que se repete por cinco dias, são cinco cliques descendo a
coluna — sem redigitar nada.

### Feriados

Os feriados nacionais vêm marcados de saída, inclusive os móveis (a Sexta-feira Santa é
calculada pela Páscoa). A marcação continua sendo **por linha, editável**, e é de propósito:
feriado compensado com folga em outro dia deve ser desmarcado, para que o trabalho naquele dia
seja apurado como dia útil, com o limite diário e o adicional de dia comum. Automatizar sem
deixar desmarcar quebraria justamente esse caso.

Dois botões acompanham: **Marcar feriados nacionais**, que restaura a marcação automática do
período, e **Desmarcar feriados**, que limpa todas. Feriado estadual ou municipal se marca na
própria linha.

### Resultado

- **Resumo** — indicadores e a composição completa das horas, separando o tempo de relógio
  do tempo computado com a hora ficta
- **Semanas** — horas por semana civil contra o limite semanal, para conferir o teto de 44h
- **Valores** — memória de cálculo verba por verba, com a fórmula ao lado de cada valor. As
  horas entram na conta sem arredondamento: 3h55 valem 3,9167h, não 3,92h — arredondar antes
  de multiplicar acumula centavos ao longo do mês
- **Alertas** — intervalo insuficiente, interjornada abaixo de 11h, mais de 2 horas extras
  no dia, sétimo dia consecutivo, semana acima do limite
- **Base legal** — o fundamento de cada regra aplicada, indicando quais opções estão ligadas

### Entrada e saída de dados

Salvamento automático no navegador, arquivo `.json` para guardar e reabrir o cartão — a
jornada padrão vai junto —, exportação em CSV (abre no Excel) e impressão em folha limpa,
que também serve de PDF.

---

## A regra do cálculo

O ponto sensível é a **hora noturna reduzida**. A hora do trabalho noturno urbano é computada
como 52 minutos e 30 segundos (CLT, art. 73, §1º). Sete horas de relógio das 22h às 5h
equivalem a **oito horas** de jornada — 8 × 52,5 = 420 minutos = 7 × 60.

A apuração percorre a jornada **minuto a minuto, em ordem cronológica**. Cada minuto recebe
um peso: 1 se for diurno, 60 ÷ 52,5 se for noturno com redução. Os minutos vão preenchendo o
limite diário na ordem em que foram trabalhados; o que passa do limite é extraordinário, e
cada parcela guarda a natureza — diurna ou noturna — do minuto que a gerou.

É isso que resolve o caso do empregado urbano das **21h às 5h**:

| | |
|---|---|
| 21h às 22h | 1 hora diurna |
| 22h às 5h | 7 horas de relógio = 8 horas noturnas computadas |
| **Total** | **9 horas** |
| Limite diário | 8 horas → 1 hora extra |
| Jornada normal | 1 hora diurna + 7 horas noturnas |
| Hora extra | **1 hora extra noturna** |

A hora extra só pode ser noturna: das 8 horas noturnas computadas, 7 foram absorvidas pela
jornada normal. É o mesmo raciocínio que o programa aplica a qualquer combinação de horário,
inclusive com dois turnos, virada de dia e feriado.

O trabalhador rural não tem hora reduzida: a hora noturna é de 60 minutos, e o mesmo horário
das 21h às 5h dá 8 horas, sem extra (Lei 5.889/73, art. 7º).

---

## Fundamentos aplicados

| Tema | Fundamento |
|---|---|
| Jornada normal e hora extra | CLT, arts. 58 e 59; CF, art. 7º, XIII e XVI |
| Tolerância de marcação | CLT, art. 58, §1º (Súmula 366 do TST cancelada em 30/06/2025) |
| Intervalo intrajornada e indenização da supressão | CLT, art. 71 e §4º |
| Intervalo interjornada | CLT, art. 66; Súmula 110 do TST |
| Noturno urbano, adicional e hora reduzida | CLT, art. 73, caput e §§ 1º e 2º |
| Noturno rural | Lei 5.889/73, art. 7º — lavoura 21h/5h, pecuária 20h/4h, adicional de 25% |
| Redução ficta também nas extras | OJ 127 da SDI-1 do TST; IRR Tema 285 |
| Prorrogação da jornada noturna | Súmulas 60, II e 376 do TST |
| Adicional noturno na base da hora extra | IRR Tema 288 do TST |
| Base de cálculo da hora extra | Súmula 264 do TST |
| DSR sobre as variáveis | Lei 605/49; Súmula 172 do TST |
| Divisores | 220 · 200 · 180 · 150 (IRR Tema 260 do TST para o divisor 200) |

**Ponto em aberto:** o IRR **Tema 92** do TST — prorrogação da jornada noturna além das 5h —
está afetado, sem tese firmada, com suspensão nacional de processos. A ferramenta segue as
Súmulas 60, II e 376 e permite desligar a prorrogação. Norma coletiva pode dispor em sentido
diverso (Tema 1046 do STF).

---

## Limites conhecidos

- Não calcula banco de horas, compensação nem jornada 12×36 com regra própria — o limite
  diário é declarado pelo usuário, dia a dia
- Não calcula reflexos das horas extras em férias, 13º e aviso prévio
- Não faz descontos de INSS e IRRF
- A indenização do intervalo segue o regime posterior à Lei 13.467/2017 — período suprimido,
  natureza indenizatória. Para fatos anteriores a 11/11/2017 valia o regime antigo: intervalo
  integral e natureza salarial, com reflexos
- A supressão de até 5 minutos (IRR Tema 14 do TST) não é descontada automaticamente
- Feriados estaduais e municipais são marcados manualmente
- A base de cálculo é o salário informado; adicionais de natureza salarial (insalubridade,
  periculosidade, gratificações) precisam ser somados a ele pelo usuário (Súmula 264 do TST)

---

## Estrutura

```
index.html                 interface
assets/css/app.css         estilo, tema claro e escuro, folha de impressão
assets/js/nucleo.js        motor de cálculo — não toca no DOM, testável isolado
assets/js/app.js           leitura de campos, montagem da tabela, apresentação
testes/nucleo.teste.js     72 verificações, sem dependência externa
build.js                   empacota tudo em dist/cartao-de-ponto.html
```

A separação existe para que a regra jurídica possa ser testada sem navegador. Toda alteração
no `nucleo.js` deve passar por `node testes/nucleo.teste.js` antes de virar distribuição.

---

Ferramenta de apuração. Os resultados dependem integralmente dos parâmetros informados e não
substituem a análise da norma coletiva aplicável nem parecer jurídico.
