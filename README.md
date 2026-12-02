# Cartão de Ponto Mensal — Edição Completa

Software de fechamento de jornada que apura o período inteiro da folha a partir do horário
real de cada dia: horas extras por faixa de adicional, diurnas e noturnas, folgas e feriados,
intervalos suprimidos, reflexo no DSR e no FGTS pelos dois métodos de cálculo, e um relatório
de auditoria preventiva com risco, fundamento e recomendação.

Roda inteiramente no navegador. **Sem servidor, sem instalação, sem cadastro e sem internet** —
nada do que se digita sai do computador.

Este repositório guarda também, em `site/`, o **cartão de ponto semanal** publicado de graça no
CALTRAB, que serve de porta de entrada para esta versão.

---

## Como usar

**Distribuição:** entregue `dist/cartao-de-ponto-mensal.html`. Arquivo único de 1,4 MB que o
comprador abre com dois cliques, em qualquer navegador, inclusive desconectado.

**Desenvolvimento:** abra `index.html`.

```bash
node testes/motor.teste.js   # 72 testes do motor de cálculo
node build.js                # gera dist/cartao-de-ponto-mensal.html
```

O build falha de propósito se o arquivo gerado buscar qualquer coisa na rede — tag com `src`
ou `href` externo, `@import` de folha de estilo, ou uso do modo de saída do jsPDF que baixa
script de CDN. É a trava que garante o funcionamento offline.

---

## O que o programa faz

### Período e configuração

Competência mensal com **fechamento em qualquer dia** — do dia 1 ao último, ou fechando no 20,
no 25, no que a empresa usar. Jornada prevista por dia da semana, limite semanal, início da
semana, trabalho **urbano ou rural** (lavoura 21h–5h, pecuária 20h–4h), horário noturno,
hora noturna reduzida, prorrogação noturna em cinco modos, tolerância do art. 58 §1º em três
modos, intervalo máximo, feriados nacionais, estaduais e municipais.

### Cartão

Uma linha por dia com **seis marcações** — entrada, duas pausas e saída —, marcadores de folga,
feriado e feriado compensado. Digitação só por números: `2200` vira `22:00` e o cursor pula
para o campo seguinte. Preenchimento em lote, cópia do dia anterior, importação de texto e
perfis de configuração salvos.

### Apuração

Horas normais e extras, diurnas e noturnas, com a hora noturna reduzida de 52min30s;
prorrogação do horário noturno (Súmulas 60, II e 376); tempo à disposição (Súmula 118);
intervalo intrajornada e interjornada suprimidos; repouso semanal de 24h + 11h (Súmula 110);
dobra de folga e feriado trabalhados; **critério da folha e critério da Justiça**, com limite
semanal proporcional nas semanas partidas; **faixas escalonadas de adicional**, com base
diária ou mensal.

A aritmética interna trabalha em **unidades de 1/7 de minuto, inteiras**: o minuto diurno vale
7 e o minuto noturno reduzido vale 8, porque 60 ÷ 52,5 = 8/7. Isso faz a conversão da hora
noturna fechar exata, sem erro de ponto flutuante acumulado ao longo do mês.

### Valores

Valor da hora, adicional noturno, horas extras por faixa, dobra, reflexo no DSR e no FGTS,
e as parcelas indenizatórias dos intervalos suprimidos apresentadas à parte — pelos **dois
métodos** de cálculo da hora extra noturna, lado a lado.

### Auditoria preventiva

Catorze riscos de jornada apontados a partir do próprio cartão, cada um com grau de risco,
fundamento legal, recomendação e valor estimado: intervalo suprimido, interjornada, repousos
da semana, folga trabalhada, mais de 2 horas extras no dia, jornada acima de 10 horas, jornada
contratual acima de 8 horas, limite semanal acima do constitucional, **marcações uniformes
(cartão "britânico", Súmula 338, III)**, variação acima da tolerância, art. 386 para a
empregada, tempo parcial com extras, tempo à disposição e horas extras habituais em regime de
compensação (Súmula 85, IV).

### Saída

Exportação em **PDF** e em **Excel**, impressão, e perfis de configuração em arquivo.

---

## Base legal

| Tema | Fundamento |
|---|---|
| Jornada normal e hora extra | CLT, arts. 58 e 59; CF, art. 7º, XIII e XVI |
| Semana de 42h e dois repousos | EC 141/2026, a partir de 16/12/2026; 40h a partir de 16/12/2027 |
| Tolerância de marcação | CLT, art. 58, §1º (Súmula 366 do TST cancelada em 30/06/2025) |
| Intervalo intrajornada | CLT, art. 71 e §4º; IRR Tema 285 do TST |
| Tempo à disposição | Súmula 118 do TST |
| Interjornada e repouso semanal | CLT, arts. 66 e 67; Súmula 110 do TST |
| Noturno urbano e hora reduzida | CLT, art. 73, caput e §§ 1º e 2º |
| Noturno rural | Lei 5.889/73, art. 7º |
| Prorrogação noturna | Súmulas 60, II e 376 do TST |
| Adicional noturno na base da extra | IRR Tema 288 do TST |
| Base de cálculo da hora extra | Súmula 264 do TST |
| DSR sobre as variáveis | Lei 605/49; Súmula 172 e IRR Tema 9 do TST |
| Divisores | IRR Temas 260 e 2 do TST |
| Dobra de folga e feriado | Lei 605/49, art. 9º; Súmula 146 do TST |
| Controle de jornada | CLT, art. 74, §2º; Súmula 338 do TST |

**Sub judice:** o IRR **Tema 92** do TST — prorrogação do trabalho noturno após as 5h — está
afetado, sem tese firmada e com suspensão nacional de processos. O programa segue as Súmulas
60, II e 376, e permite escolher entre cinco modos de tratamento, inclusive o de não aplicar.

---

## Estrutura

```
index.html                 interface (fontes)
assets/css/app.css         estilo, modo escuro, folha de impressão
assets/js/motor.js         motor de cálculo — não toca no DOM, testável isolado
assets/js/app.js           leitura de campos, grade do período, apresentação
assets/vendor/             jsPDF, jsPDF-AutoTable e SheetJS, com as licenças
testes/motor.teste.js      72 testes, sem dependência externa
build.js                   empacota tudo em dist/cartao-de-ponto-mensal.html
LICENCA.md                 termos de uso do produto
site/                      cartão de ponto semanal, versão gratuita do CALTRAB
```

O motor vive separado da interface para que a regra jurídica possa ser testada sem navegador.
Toda alteração nele passa por `node testes/motor.teste.js` antes de virar distribuição.

---

## Limites conhecidos

- Banco de horas e compensação não são apurados: a jornada prevista é declarada dia a dia
- Não calcula reflexos em férias, 13º e aviso prévio, nem descontos de INSS e IRRF
- A base de cálculo é a remuneração informada; adicionais de natureza salarial — insalubridade,
  periculosidade, gratificações — devem ser somados a ela pelo usuário (Súmula 264 do TST)
- Um empregado por arquivo; para vários, a planilha que acompanha o produto

---

Ferramenta de apuração. O resultado depende integralmente dos parâmetros informados e não
substitui a análise da norma coletiva aplicável nem parecer jurídico.

Gilberto Braga · OAB/PR 111.943 — metodologia de cálculo
Flávia Braga · OAB/PR 74.320 — revisão jurídica
